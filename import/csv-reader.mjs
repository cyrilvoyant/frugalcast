export function parseCSV(text,{header=true,separator:chosen='auto'}={}){
  text=String(text).replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
  const counts=new Map([[';',0],['\t',0],[',',0]]);let inQuote=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(inQuote&&text[i+1]==='"')i++;else inQuote=!inQuote;}
    else if(c==='\n'&&!inQuote)break;else if(!inQuote&&counts.has(c))counts.set(c,counts.get(c)+1);}
  const scores=Array.from(counts);
  const separator=chosen==='auto'?scores.sort((a,b)=>b[1]-a[1])[0][0]:chosen;
  if(![',',';','\t'].includes(separator))throw Error('Choose a comma, semicolon or tab CSV separator.');
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quoted&&text[i+1]==='"'){cell+='"';i++;}else if(quoted||cell==='')quoted=!quoted;else cell+=c;
    }else if(c===separator&&!quoted){row.push(cell);cell='';}
    else if(c==='\n'&&!quoted){row.push(cell);rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(quoted)throw Error('CSV contains an unclosed quoted field.');
  if(cell.length||row.length){row.push(cell);rows.push(row);}
  while(rows.length&&rows.at(-1).every(v=>!v.trim()))rows.pop();
  if(!rows.length)throw Error('The CSV is empty.');
  const width=rows[0].length;
  const names=header?rows.shift().map((name,i)=>name.trim()||`Column ${i+1}`):Array.from({length:width},(_,i)=>`Column ${i+1}`);
  if(new Set(names).size!==names.length)throw Error('CSV column names must be distinct.');
  for(let i=0;i<rows.length;i++){
    if(rows[i].length===1&&!rows[i][0].trim())rows[i]=Array(width).fill('');
    if(rows[i].length!==width)throw Error(`CSV row ${i+1+(header?1:0)} has ${rows[i].length} fields; expected ${width}.`);
  }
  if(rows.length<2)throw Error('The CSV needs at least two data rows.');
  return {names,rows,separator,header};
}
