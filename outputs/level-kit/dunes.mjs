import {buildSync} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
const script=buildSync({entryPoints:['dunes.js'],bundle:true,minify:true,write:false}).outputFiles[0].text
const licenses=['three','simplex-noise'].map(name=>readFileSync('../../node_modules/'+name+'/LICENSE','utf8')).join('\n')
writeFileSync('dunes.html',`<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Обрій · Дюни</title>
<style>
body{margin:0;background:#23222a;color:#fff4df;font:14px system-ui;overflow:hidden}
section{position:fixed;bottom:4vh;left:3vw;padding:20px;width:min(270px,80vw);background:#18141aeb;border:1px solid #fff3;border-radius:14px;max-height:78vh;overflow:auto}
small{font:11px monospace;letter-spacing:2px;color:#ffc28b}
h1{font-size:24px;margin:6px 0 10px}
label{display:block;margin:13px 0 0;font-size:13px}
output{float:right;color:#ffcc92}
input{width:100%;accent-color:#ffb477;margin:7px 0 2px}
button{background:#ffbd84;border:none;padding:10px 12px;border-radius:6px;cursor:pointer;font-weight:bold;margin:12px 4px 0 0}
#reset{color:white;background:#ffffff19}
aside{position:fixed;right:3vw;top:4vh;font-size:12px;text-shadow:0 1px 4px #111}
@media(max-width:650px){section{padding:12px;bottom:2vh}label{margin-top:5px}h1{font-size:17px}aside{top:2vh}}
</style><body><section><small>ОБРІЙ / LEVEL KIT</small><h1>Піщані дюни</h1><div id="controls"></div>
<button id="seed">Інший рельєф · <span id="number">2187</span></button><button id="reset">Скинути</button></section><aside>Перетягни для огляду · Колесо для наближення</aside>
<!--${licenses}--><script>${script.replaceAll('</script','<\\/script')}</script></body></html>`)
