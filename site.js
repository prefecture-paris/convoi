const $=i=>document.getElementById(i),fr=document.documentElement.lang==='fr',W=JSON.parse($('mots').textContent);
/* invitation : le code est apres #, il n'est jamais envoye au site */
function invite(){
  const x=location.hash.slice(1),m=x.toUpperCase().match(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/),bad=!m&&x&&!document.getElementById(x);
  if(x&&!m&&!bad&&!$('inv').hidden)return; // un lien du menu garde l'invitation affichee
  $('inv').hidden=!m&&!bad;$('accueil').hidden=!!(m||bad);
  $('invt').textContent=m?W.jt:W.bt;$('invp').textContent=m?W.jp:W.bp;
  for(const i of ['code','ouvrir','copier'])$(i).hidden=!m;
  if(m){$('code').textContent=m[0];$('ouvrir').href='intent://join/'+m[0]+'#Intent;scheme=convoi;package=app.convoi;end';$('copier').onclick=()=>copy(m[0],$('copier'));scrollTo(0,0)}
}
function copy(t,b){const o=b.dataset.t||(b.dataset.t=b.textContent);navigator.clipboard.writeText(t).then(()=>{b.textContent=W.ok;setTimeout(()=>b.textContent=o,2500)},()=>prompt(o,t))}
addEventListener('hashchange',invite);invite();
$('adr').onclick=()=>copy($('adr').dataset.u,$('adr'));
/* demo : Lea ralentit, la bulle suit */
const nf=n=>n<1000?n+' m':(n/1000).toFixed(1).replace('.',fr?',':'.')+' km',arc=(e,f)=>{f=Math.min(1,f);e.setAttribute('stroke-dasharray',f*100+' 200');e.setAttribute('stroke-dashoffset',-(50-f*50));e.setAttribute('stroke',f>=1?'#ff4b40':f>.7?'#ffb35c':'#35c46f')};
let loin=null;
function demo(){
  const d=+$('ecart').value,w=$('scene').clientWidth,c=$('lea').clientWidth,x0=$('toi').offsetLeft-c-14,k=(d-150)/1250;
  $('lea').style.left=x0-k*(x0+c*.62)+'px';$('b-bas').textContent=nf(d);arc($('b-arc'),d/1000);
  const l=d>=1000;$('d').textContent=nf(d);$('ecart').setAttribute('aria-valuetext',nf(d));
  if(l!==loin){loin=l;$('alerte').classList.toggle('non',!l);$('alerte').setAttribute('aria-hidden',!l);$('etatd').textContent=l?W.loin:W.pres}
}
{$('ecart').oninput=demo;addEventListener('resize',demo);addEventListener('hashchange',demo);demo()}
/* une video a la fois */
const vs=[...document.querySelectorAll('video')];vs.forEach(v=>v.onplay=()=>vs.forEach(o=>o!==v&&o.pause()));
/* contact */
$('form').onsubmit=async e=>{
  e.preventDefault();const f=e.target,b=f.querySelector('button'),say=f.message.value.trim(),mail=f.retour.value.trim();
  if(!say){$('etat').textContent=W.vide;f.message.focus();return}
  if(f.site.value)return;
  b.disabled=true;$('etat').textContent=W.envoi;
  try{
    const c=await (await fetch(document.body.dataset.base+'config.json',{cache:'no-store'})).json();
    const r=await fetch(c.report,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({text:say,info:'Convoi site ('+document.documentElement.lang+')\n'+W.rep+' : '+(mail||'-')})});
    $('etat').textContent=r.ok?W.merci:r.status===429?W.trop:W.rate;if(r.ok)f.reset();
  }catch(x){$('etat').textContent=W.rate}
  b.disabled=false;
};
