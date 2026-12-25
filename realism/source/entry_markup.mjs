import {readFileSync} from 'node:fs'
import {cameraNames} from './show.mjs'
function read(file) {
  return readFileSync(new URL(file,import.meta.url),'utf8')
}

function medallion() {
  const rays=Array.from({length:16},(_,i)=>
    '<path transform="rotate('+22.5*i+' 40 40)" d="M40 4 Q48 17 40 24 Q32 17 40 4" fill="#ffda86" stroke="#a86625" stroke-width="1.4"/>').join('')
  return '<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="38" fill="#662f13" stroke="#f7c866" stroke-width="2"/>'+rays+
    '<circle cx="40" cy="40" r="23" fill="#391416" stroke="#fbcb68" stroke-width="3"/></svg>'
}

function ribbon(colors) {
  let svg=read('standard.svg')
  for(const [i,token] of ['BRIGHT','MID','DEEP'].entries())svg=svg.replaceAll(token,colors[i])
  return 'url("data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64')+'")'
}


function cameras() {
  const paths={
    Auto:'M12 2v4m0 12v4M2 12h4m12 0h4M5 5h3m8 0h3M5 19h3m8 0h3M12 8l1.4 2.6L16 12l-2.6 1.4L12 16l-1.4-2.6L8 12l2.6-1.4Z',
    Chase:'M4 20 9 4M20 20 15 4M12 18v-5m-3 2 3-3 3 3M12 8V5',
    Trackside:'M2 6h14M2 18h14M5 12h16m-4-4 4 4-4 4',
    Hooves:'M2 18h20M2 14l4-2 5 1 2 2m0-10-2 8m3-2 2-6M4 9l2-2m-3 5H1m17-3 3 2',
    Runner:'M9 6a2 2 0 1 1 4 0 2 2 0 1 1-4 0ZM8 9l4 1 5 4 4-2M12 10l-3 5-6 2m6-2 5 1 2 5M4 13l3-4',
    'Head-on':'M4 20 9 4M20 20 15 4M12 7v10m-3-3 3 3 3-3'
  }
  return cameraNames.map((name,i)=>`<button type="button" id="view${i}" role="menuitemradio" aria-checked="${i===0}" tabindex="-1">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>${name}</button>`).join('')
}

export function titlePage(markup,logo) {
  if(!markup.includes('<!-- title styles -->') || !logo)throw Error('Missing title screen')
  const css=read('opening.css')
    .replace('RED_BANNER',ribbon(['#de4021','#b31e18','#7b0714']))
    .replace('BLUE_BANNER',ribbon(['#2d69be','#134496','#0e234e']))
  return markup.replace('<!-- title styles -->',()=>'<style>'+css+'</style>')
    .replace('<!-- controls styles -->',()=>'<style>'+read('controls.css')+'</style>')
    .replace('<!-- camera choices -->',cameras)
    .replaceAll('<!-- seal -->',medallion)
    .replaceAll('<!-- logo -->',()=>logo)
}
