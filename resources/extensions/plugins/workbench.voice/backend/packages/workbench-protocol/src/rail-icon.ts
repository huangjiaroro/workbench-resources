// A 24×24 monochrome glyph. This is geometry, never markup, an asset URL, CSS, or an SVG document.
export function validRailIcon(value:unknown): value is string {
  if(typeof value!=='string'||value.length>1024||!/^M /.test(value))return false;
  const segments=value.split(/ (?=[MLQCZ](?: |$))/);
  if(segments.length>80)return false;
  let drawn=false;
  for(const segment of segments){
    const [command,...coordinates]=segment.split(' ');
    const count=command==='M'||command==='L'?2:command==='Q'?4:command==='C'?6:command==='Z'?0:-1;
    if(coordinates.length!==count||!coordinates.every(n=>/^(?:0|[1-9][0-9]?)(?:\.[0-9]{1,2})?$/.test(n)&&Number(n)<=24))return false;
    if(command==='Q'||command==='L'||command==='C')drawn=true;
  }
  return drawn;
}
