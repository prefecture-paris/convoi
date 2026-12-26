/* Carte "Convoi" : style maison sur les donnees OpenMapTiles / OpenStreetMap servies par OpenFreeMap. Sans compte ni jeton. */
function convoiStyle(night){
 const C=night?{land:'#1c1735',town:'#231d40',wood:'#1c2f3a',grass:'#1f2f3a',park:'#21343f',water:'#1c3f66',build:'#352b5e',buildTop:'#43376f',edge:'#130f27',minor:'#443a70',mid:'#574b88',prim:'#7d5a5a',trunk:'#96644f',way:'#b57546',path:'#3a3164',rail:'#4b4077',text:'#fff6ea',soft:'#b9aedd',halo:'#17122e',wtext:'#8fc4ef',ptext:'#86cfa8'}
 :{land:'#f1f0ea',town:'#ebeae5',wood:'#c4dfb8',grass:'#d5e8c6',park:'#cbe6bb',water:'#94cbf2',build:'#dcd9d2',buildTop:'#e9e7e1',
   edge:'#c9c6bd',minor:'#ffffff',mid:'#ffffff',prim:'#ffe08a',trunk:'#ffcf5c',way:'#ffb43d',path:'#e3dccd',rail:'#b9b6b0',
   text:'#1c2229',soft:'#59636f',halo:'#ffffff',wtext:'#2f73ad',ptext:'#2f7a4c'};
 const S='openmaptiles',B=['Noto Sans Bold'],R=['Noto Sans Regular'],z=(...a)=>['interpolate',['exponential',1.5],['zoom'],...a],li=(...a)=>['interpolate',['linear'],['zoom'],...a];
 const cl=['get','class'],is=(...a)=>['match',cl,a,true,false],br=['coalesce',['get','brunnel'],''],name=['coalesce',['get',`name:${(navigator.language||'fr').slice(0,2)}`],['get','name:latin'],['get','name']];
 const T={motorway:['motorway'],trunk:['trunk'],primary:['primary'],secondary:['secondary'],tertiary:['tertiary'],minor:['minor','service','track']};
 const W={motorway:[5,.8,9,2.6,14,8,18,34],trunk:[6,.7,10,2.2,14,7,18,30],primary:[7,.5,11,2,14,6,18,28],secondary:[9,.5,12,2,14,5,18,24],tertiary:[10,.5,13,2.4,18,22],minor:[12,.3,14,2,18,16]};
 const col={motorway:C.way,trunk:C.trunk,primary:C.prim,secondary:C.mid,tertiary:C.mid,minor:C.minor},order=['minor','tertiary','secondary','primary','trunk','motorway'];
 const link=['==',['coalesce',['get','ramp'],0],1],w=(k,plus)=>{const a=W[k],o=[];for(let i=0;i<a.length;i+=2){const v=a[i+1]+(plus?(a[i]>=14?2.6:a[i]>=11?1.6:0):0);o.push(a[i],['case',link,v*.55,v])}return z(...o)};
 const road=(k,mode,cas)=>({id:`${mode}-${k}${cas?'-c':''}`,type:'line',source:S,'source-layer':'transportation',minzoom:cas?11:W[k][0],
  filter:['all',['match',cl,T[k],true,false],mode==='tunnel'?['==',br,'tunnel']:mode==='bridge'?['==',br,'bridge']:['match',br,['tunnel','bridge'],false,true]],
  layout:{'line-cap':mode==='road'?'round':'butt','line-join':'round'},paint:{'line-color':cas?C.edge:col[k],'line-width':w(k,cas),...(mode==='tunnel'?{'line-opacity':cas?.6:.45,...(cas?{'line-dasharray':[1.2,.8]}:{})}:{})}});
 const roads=m=>[...order.map(k=>road(k,m,true)),...order.map(k=>road(k,m,false))];
 const fill=(id,layer,filter,color,o=1,extra)=>({id,type:'fill',source:S,'source-layer':layer,...(filter?{filter}:{}),paint:{'fill-color':color,'fill-opacity':o,'fill-antialias':false},...extra});
 const place=(id,cls,size,min,max,color,font=B)=>({id,type:'symbol',source:S,'source-layer':'place',minzoom:min,maxzoom:max,filter:is(...cls),
  layout:{'text-field':name,'text-font':font,'text-size':size,'text-max-width':8,'symbol-sort-key':['coalesce',['get','rank'],50],'text-padding':6},paint:{'text-color':color,'text-halo-color':C.halo,'text-halo-width':1.8}});
 const ref=['coalesce',['get','ref'],''],first=['slice',['concat',ref,' '],0,1];
 return {version:8,name:'Convoi',glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources:{[S]:{type:'vector',url:'https://tiles.openfreemap.org/planet'}},
  light:{anchor:'viewport',position:[1.3,210,35],intensity:night?.25:.35,color:night?'#9fb6d8':'#ffffff'},
  layers:[
   {id:'bg',type:'background',paint:{'background-color':C.land}},
   fill('built','landuse',is('residential','suburb','neighbourhood','commercial','industrial','retail'),C.town,li(9,0,11,1)),
   fill('wood','landcover',is('wood'),C.wood,.9),fill('grass','landcover',is('grass','farmland'),C.grass,['match',cl,'farmland',.25,.8]),
   fill('park','park',null,C.park,.55),fill('pitch','landuse',is('pitch','cemetery','stadium'),C.park,.7),
   fill('water','water',['!=',br,'tunnel'],C.water),
   {id:'river',type:'line',source:S,'source-layer':'waterway',filter:['!=',br,'tunnel'],layout:{'line-cap':'round'},paint:{'line-color':C.water,'line-width':z(8,.4,14,2,18,8)}},
   {id:'runway',type:'line',source:S,'source-layer':'aeroway',minzoom:10,filter:['==',['geometry-type'],'LineString'],paint:{'line-color':C.mid,'line-width':z(10,1,14,10,18,40)}},
   ...roads('tunnel'),
   {id:'path',type:'line',source:S,'source-layer':'transportation',minzoom:14.5,filter:is('path','pedestrian'),layout:{'line-cap':'round'},paint:{'line-color':C.path,'line-width':z(14,.8,18,6)}},
   {id:'rail',type:'line',source:S,'source-layer':'transportation',minzoom:12,filter:is('rail','transit'),paint:{'line-color':C.rail,'line-width':z(12,.6,18,4),'line-opacity':['case',['==',br,'tunnel'],0,1]}},
   ...roads('road'),...roads('bridge'),
   {id:'border',type:'line',source:S,'source-layer':'boundary',filter:['all',['<=',['get','admin_level'],2],['!=',['get','maritime'],1]],paint:{'line-color':C.soft,'line-width':li(4,.8,10,2.5),'line-dasharray':[3,2]}},
   {id:'b3d',type:'fill-extrusion',source:S,'source-layer':'building',minzoom:14,filter:['!=',['get','hide_3d'],true],
    paint:{'fill-extrusion-color':['interpolate',['linear'],['coalesce',['get','render_height'],5],0,C.build,60,C.buildTop],'fill-extrusion-height':li(14,0,15.2,['coalesce',['get','render_height'],5]),'fill-extrusion-base':li(14,0,15.2,['coalesce',['get','render_min_height'],0]),'fill-extrusion-opacity':night?.82:.78,'fill-extrusion-vertical-gradient':true}},
   {id:'wname',type:'symbol',source:S,'source-layer':'water_name',layout:{'text-field':name,'text-font':R,'text-size':14,'text-max-width':7},paint:{'text-color':C.wtext,'text-halo-color':C.halo,'text-halo-width':1}},
   {id:'street',type:'symbol',source:S,'source-layer':'transportation_name',minzoom:13,filter:is('primary','secondary','tertiary','minor','trunk'),
    layout:{'symbol-placement':'line','text-field':name,'text-font':B,'text-size':li(13,11,17,15),'symbol-spacing':320,'text-max-angle':35,'text-padding':12},paint:{'text-color':C.text,'text-halo-color':C.halo,'text-halo-width':1.8}},
   {id:'shield',type:'symbol',source:S,'source-layer':'transportation_name',minzoom:8,filter:['all',['has','ref'],is('motorway','trunk','primary','secondary'),['<=',['length',ref],7]],
    layout:{'symbol-placement':['step',['zoom'],'point',11,'line'],'symbol-spacing':420,'text-field':ref,'text-font':B,'text-size':12,'text-rotation-alignment':'viewport','icon-rotation-alignment':'viewport','text-pitch-alignment':'viewport','icon-pitch-alignment':'viewport',
     'icon-image':['match',first,'A','sh-a','E','sh-e','N','sh-n','D','sh-d','M','sh-m','sh-x'],'icon-text-fit':'both','icon-text-fit-padding':[3,6,2,6],'text-padding':20},paint:{'text-color':['match',first,'D','#15181b','#ffffff']}},
   {id:'fuel',type:'symbol',source:S,'source-layer':'poi',minzoom:13.5,filter:is('fuel'),layout:{'icon-image':'fuel','icon-size':li(13.5,.75,17,1),'text-field':['step',['zoom'],'',15.5,name],'text-font':B,'text-size':12,'text-anchor':'top','text-offset':[0,1.4],'text-optional':true},paint:{'text-color':C.text,'text-halo-color':C.halo,'text-halo-width':1.6}},
   place('hamlet',['hamlet','suburb','neighbourhood','quarter'],li(12,12,16,15),12,16,C.soft),place('village',['village'],li(9,12,14,17),9,15.5,C.text),
   place('town',['town'],li(7,12,13,21),7,15,C.text),place('city',['city'],li(4,12,8,18,13,28),4,14.5,C.text),place('country',['country'],li(3,12,7,20),2,8,C.soft)
  ]};
}
/* Cartouches de route et stations, dessines ici : pas d'image a telecharger. */
function convoiImage(map,id){
 if(map.hasImage(id))return;
 const c=document.createElement('canvas'),x=c.getContext('2d'),r=2;
 const box=(w,h,rad,f)=>{x.beginPath();x.roundRect?x.roundRect(0,0,w,h,rad):x.rect(0,0,w,h);x.fillStyle=f;x.fill()};
 if(id.startsWith('sh-')){
  const [bg,ed]={a:['#c8241f','#fff'],n:['#c8241f','#fff'],e:['#137a43','#fff'],d:['#ffd23c','#15181b'],m:['#1187b8','#fff'],x:['#6a4bd0','#fff']}[id[3]]||['#6a4bd0','#fff'];
  c.width=c.height=24*r;x.scale(r,r);box(24,24,6,bg);x.beginPath();x.roundRect?x.roundRect(1.6,1.6,20.8,20.8,4.6):x.rect(1.6,1.6,20.8,20.8);x.strokeStyle=ed;x.lineWidth=1.2;x.stroke();
  map.addImage(id,x.getImageData(0,0,48,48),{pixelRatio:r,stretchX:[[16,32]],stretchY:[[16,32]],content:[10,8,38,40]});
 }else if(id==='fuel'){
  c.width=c.height=32*r;x.scale(r,r);box(32,32,8,'#fff');x.translate(1.5,1.5);box(29,29,6.8,'#6a4bd0');x.translate(4.9,4.9);x.scale(.8,.8);x.strokeStyle='#fff';x.lineWidth=2.4;x.lineCap=x.lineJoin='round';x.stroke(new Path2D(ICONS.station));
  map.addImage(id,x.getImageData(0,0,64,64),{pixelRatio:r});
 }
}
