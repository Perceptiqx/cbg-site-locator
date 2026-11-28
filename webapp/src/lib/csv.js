// Preserve numbers, quoting and multiline text; imported strings cannot become spreadsheet formulas.
export function csvCell(value){
 let text=value==null?'':typeof value==='object'?JSON.stringify(value):String(value);
 if(typeof value!=='number'&&/^[\s\uFEFF]*[=+\-@\t\r]/.test(text))text="'"+text;
 return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;
}
export const toCSV=(rows,columns)=>[columns.map(csvCell).join(','),...rows.map(row=>columns.map(key=>csvCell(row[key])).join(','))].join('\r\n');
