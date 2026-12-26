#!/bin/bash
# Serveur Convoi : liaison des voitures (MQTT sur WebSocket chiffre) et rapports de bug.
# Colle dans "Cloud-init script" a la creation du serveur Oracle (Ubuntu). Journal : /var/log/convoi.log
exec > /var/log/convoi.log 2>&1
set -x
export DEBIAN_FRONTEND=noninteractive
for i in 1 2 3 4 5; do apt-get update && apt-get install -y mosquitto caddy python3 curl && break; sleep 20; done
# Pare-feu interne des images Oracle : seul SSH est ouvert au depart
for p in 80 443; do iptables -C INPUT -p tcp --dport $p -j ACCEPT || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT; done
netfilter-persistent save || true
IP=
while [ -z "$IP" ]; do for u in https://checkip.amazonaws.com https://api.ipify.org; do IP=$(curl -4 -fsS -m 10 $u | grep -oE '^[0-9.]+$') && break; done; [ -z "$IP" ] && sleep 10; done
HOST=${IP//./-}.sslip.io
mkdir -p /etc/convoi /opt/convoi
echo $HOST > /etc/convoi/host
cat > /etc/mosquitto/conf.d/convoi.conf <<'F'
listener 9001 127.0.0.1
protocol websockets
allow_anonymous true
acl_file /etc/mosquitto/convoi.acl
persistence false
message_size_limit 300000
max_queued_messages 200
max_connections 5000
F
sed -i 's/^persistence /#&/' /etc/mosquitto/mosquitto.conf
echo 'topic readwrite convoi/+' > /etc/mosquitto/convoi.acl
cat > /opt/convoi/relais.py <<'F'
#!/usr/bin/env python3
"""Relais Convoi : recoit les rapports de bug et les poste sur Discord. L'adresse est lue dans /etc/convoi/webhook."""
import json, re, sys, time, urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock

FILE = sys.argv[1] if len(sys.argv) > 1 else '/etc/convoi/webhook'
WINDOW, PER_IP, TOTAL = 600, 3, 40
hits, lock = [], Lock()

def allowed(ip):
    now = time.time()
    with lock:
        hits[:] = [h for h in hits if now - h[0] < WINDOW]
        if len(hits) >= TOTAL or sum(h[1] == ip for h in hits) >= PER_IP: return False
        hits.append((now, ip))
        return True

def text(v, most):
    return re.sub(r'[\x00-\x08\x0b-\x1f]', '', v).replace('```', "'''").strip()[:most] if isinstance(v, str) else ''

class Handler(BaseHTTPRequestHandler):
    timeout = 15
    def log_message(self, *a): pass
    def say(self, code, body):
        self.send_response(code); self.send_header('Content-Type', 'text/plain; charset=utf-8'); self.end_headers(); self.wfile.write(body.encode())
    def do_GET(self): self.say(200, 'Relais Convoi')
    def do_POST(self):
        try: n = int(self.headers.get('Content-Length', 0))
        except ValueError: n = 0
        if not 0 < n <= 12000: return self.say(413, 'Taille')
        try: b = json.loads(self.rfile.read(n))
        except ValueError: return self.say(400, 'JSON attendu')
        if not isinstance(b, dict) or not text(b.get('info'), 2600).startswith('Convoi '): return self.say(400, 'Rapport attendu')
        try: hook = open(FILE).read().strip()
        except OSError: hook = ''
        if not hook: return self.say(503, 'Webhook absent')
        if not allowed(self.headers.get('X-Forwarded-For', '?').split(',')[-1].strip()): return self.say(429, 'Trop de rapports')
        body = {'username': 'Bugs Convoi', 'allowed_mentions': {'parse': []}, 'embeds': [{'title': 'Nouveau rapport', 'color': 0xff7a45,
                'description': (text(b.get('text'), 1000) or '(sans message)') + '\n```\n' + text(b['info'], 2600) + '\n```', 'timestamp': datetime.now(timezone.utc).isoformat()}]}
        try:
            urllib.request.urlopen(urllib.request.Request(hook, json.dumps(body).encode(), {'Content-Type': 'application/json', 'User-Agent': 'ConvoiRelais/1'}), timeout=10).close()
        except Exception: return self.say(502, 'Discord ne repond pas')
        self.say(200, 'ok')

if __name__ == '__main__': ThreadingHTTPServer(('127.0.0.1', 8090), Handler).serve_forever()
F
cat > /etc/systemd/system/convoi-relais.service <<'F'
[Unit]
After=network-online.target
[Service]
ExecStart=/usr/bin/python3 /opt/convoi/relais.py
DynamicUser=yes
LoadCredential=webhook:/etc/convoi/webhook
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
F
sed -i 's#relais.py$#relais.py ${CREDENTIALS_DIRECTORY}/webhook#' /etc/systemd/system/convoi-relais.service
touch /etc/convoi/webhook; chmod 600 /etc/convoi/webhook
cat > /usr/local/bin/convoi-webhook <<'F'
#!/bin/bash
# Enregistre l'adresse Discord sans l'afficher ni la garder dans l'historique
read -rsp "Colle l'adresse du webhook Discord, puis Entree : " u; echo
[[ $u =~ ^https://(discord|discordapp)\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$ ]] || { echo "Adresse invalide."; exit 1; }
echo "$u" | sudo tee /etc/convoi/webhook >/dev/null; sudo chmod 600 /etc/convoi/webhook; sudo systemctl restart convoi-relais && echo "C'est enregistre."
F
chmod +x /usr/local/bin/convoi-webhook
cat > /etc/caddy/Caddyfile <<F
$HOST {
  handle /mqtt {
    reverse_proxy 127.0.0.1:9001
  }
  handle /bug {
    reverse_proxy 127.0.0.1:8090
  }
  handle {
    respond "Serveur Convoi" 200
  }
}
F
systemctl daemon-reload
systemctl enable convoi-relais mosquitto caddy
systemctl restart convoi-relais mosquitto caddy
echo "Pret : https://$HOST"
