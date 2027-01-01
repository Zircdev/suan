const fs=require('fs');
const p='H:/New RuiHub/server/server.js';
let s=fs.readFileSync(p,'utf8');
const startMark='// ==================== 金融 / 股票 / 湿纸巾 ====================\r\n// 数据文件';
let i=s.indexOf(startMark);
if(i<0){const alt='// ==================== 金融 / 股票 / 湿纸巾 ====================\n// 数据文件';i=s.indexOf(alt);console.log('alt idx',i);}
const endMark='  // GET /api/shop?username=';
const j=s.indexOf(endMark,i);
console.log('i',i,'j',j);
if(i<0||j<0)process.exit(1);
let mod=fs.readFileSync('H:/New RuiHub/server/finance-module.js','utf8').replace(/\r\n/g,'\n').replace(/\n/g,'\r\n').trimEnd();
s=s.slice(0,i)+mod+'\r\n\r\n\r\n'+s.slice(j);
fs.writeFileSync(p,s,'utf8');
console.log('written len',s.length);
