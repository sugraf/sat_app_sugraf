import fs from 'node:fs/promises';
import { SpreadsheetFile, Workbook } from '@oai/artifact-tool';

const root = 'H:/Mi unidad/SAT-App/Comerciales/Documentos';
const outPath = `${root}/Catalogo_ofertas_genericas.xlsx`;
const extracted = JSON.parse(await fs.readFile('work/catalogo_pdf_text.json', 'utf8'));
const specials = [
  ['OF-01','Cartón pluma Extramax','Ofertas especiales','2026-10-15','REVISAR','1530×3050×5: 31,65 €/ud; 1530×3050×10: 41,30 €/ud; 2060×3050×5: 47,25 €/ud; 2060×3050×10: 55,60 €/ud + IVA.'],
  ['OF-02','PVC espumado blanco Forex','Ofertas especiales','2026-10-15','REVISAR','3050×2030×3: 31,95 €/ud; 3050×2030×5: 53,25 €/ud + IVA.'],
  ['OF-03','Lona fundida','Ofertas especiales','2026-10-23','REVISAR','1,35 €/m² + IVA; rollos: 1,05×50 m 69,90 €/ud; 1,37×50 m 92,30 €/ud; 1,60×50 m 108,00 €/ud.'],
  ['OF-04','Plancha Rhino (oferta noviembre 2026)','Ofertas especiales','2026-11-12','CADUCADA','600×730×0,30: 4,88 €/m², 2,14 €/ud; 790×1030×0,30: 4,88 €/m², 3,97 €/ud; 1145×1430×0,40: 6,44 €/m², 10,54 €/ud.'],
  ['OF-05','Microdot blanco (compra por palé)','Ofertas especiales','2026-11-17','REVISAR','2,60 €/m² + IVA; rollo 1,06×50 m: 137,80 €/ud.'],
  ['OF-06','Vinilo ácido','Ofertas especiales','','REVISAR','230,60 €/ud; 199,00 €/ud a partir de 3 unidades.'],
  ['OF-07','Printfoam sin corte (Navidad)','Ofertas especiales','2026-12-09','REVISAR','3050×2030×10: 73,90 €/ud + IVA.'],
  ['OF-08','PVC blanco sin corte (Navidad)','Ofertas especiales','2026-12-09','REVISAR','3050×1560×19: 122,52 €/ud; 3050×1220×19: 95,82 €/ud.'],
];
const tariffs = [
  ['TA-01','Tarifa oferta especial - vinilo corte','Tarifas > Flexibles','2026','VIGENTE','Tarifa 2026. El PDF indica precios sin IVA.'],
  ['TA-02','Tarifa Zaragoza y alrededores - vinilo corte','Tarifas > Flexibles','2026','VIGENTE','Tarifa 2026 por zona. El PDF indica precios sin IVA.'],
  ['TA-03','Tarifa 2026 - Metacrilato extrusión y colada','Tarifas > Rígidos','2026','VIGENTE','Tarifa anual 2026. Confirmar actualización al cambiar de año.'],
  ['TA-04','Tarifa 2026 - Panel composite','Tarifas > Rígidos','2026','VIGENTE','Tarifa anual 2026. Confirmar actualización al cambiar de año.'],
  ['TA-05','Tarifa 2026 - PVC espumado Forex blanco y color','Tarifas > Rígidos','2026','VIGENTE','Tarifa anual 2026. Confirmar actualización al cambiar de año.'],
];
const metadata = [...specials, ...tariffs];
const rows = metadata.map(([id,nombre,seccion,fecha,estado,resumen]) => {
  const src = extracted.find(x => x.ruta.split(/[\\/]/).at(-1).replace(/\.pdf$/i,'') === filenameFor(id));
  return [id,nombre,seccion,fecha,estado,resumen,filenameFor(id),src?.ruta || ''];
});
function filenameFor(id) {
 const map={
 'OF-01':'9000806_Carton pluma extramax_OFERTA ESPECIAL','OF-02':'9000806_PVC Espumado Blanco Forex_OFERTA ESPECIAL','OF-03':'9000814_Lona fundida_OFERTA ESPECIAL',
 'OF-04':'9000843_Plancha Rhino_OFERTA NOVIEMBRE 2026','OF-05':'ESPECIAL_Microdot blanco_COMPRA POR PALET','OF-06':'OF VINILO ACIDO_SUGRAF Tecnologia y Producto',
 'OF-07':'OFERTA ESPECIAL _Printfoam sin corte_NAVIDAD','OF-08':'OFERTA ESPECIAL _PVC Blanco sin corte_NAVIDAD',
 'TA-01':'Tarifa_Oferta_especial_IVA','TA-02':'Tarifa_Zaragoza_y_alrededores_IVA',
 'TA-03':'Tarifa SUGRAF 2026 - Metacrilato extrusion y colada','TA-04':'Tarifa SUGRAF 2026 - Panel composite','TA-05':'Tarifa SUGRAF 2026 - PVC espumado Forex blanco y color'};
 return map[id];
}
const contentRows=[];
for (const pdf of extracted) for (let i=0;i<pdf.paginas.length;i++) {
  const base=pdf.ruta.split(/[\\/]/).at(-1).replace(/\.pdf$/i,'');
  const ref=metadata.find(x=>filenameFor(x[0])===base)?.[0] || '';
  contentRows.push([ref,pdf.ruta,i+1,pdf.paginas[i].trim()]);
}
const wb=Workbook.create();
const sh=wb.worksheets.add('Catálogo');
sh.getRange('A1:H1').merge(); sh.getRange('A1').values=[['SUGRAF | Catálogo de ofertas especiales y tarifas']];
sh.getRange('A2:H2').merge(); sh.getRange('A2').values=[['Estados: VIGENTE = tarifa 2026; REVISAR = sin fecha de fin confirmada; CADUCADA = no mostrar en selector. Consultar el PDF de origen antes de cotizar.']];
sh.getRange('A4:H4').values=[['ID','Nombre para el selector','Sección','Fecha documento / periodo','Estado','Resumen de precios o condiciones','PDF de origen','Ruta en Documentos']];
sh.getRange(`A5:H${4+rows.length}`).values=rows;
sh.getRange('A1:H1').format={fill:'#103B57',font:{name:'Aptos Display',size:16,bold:true,color:'#FFFFFF'},rowHeight:32,verticalAlignment:'center'};
sh.getRange('A2:H2').format={fill:'#EAF2F6',font:{name:'Aptos',size:10,color:'#34495E'},wrapText:true,rowHeight:34,verticalAlignment:'center'};
sh.getRange('A4:H4').format={fill:'#1B6C75',font:{name:'Aptos',size:10,bold:true,color:'#FFFFFF'},wrapText:true,rowHeight:30,verticalAlignment:'center'};
sh.getRange(`A5:H${4+rows.length}`).format={font:{name:'Aptos',size:10,color:'#23313A'},wrapText:true,verticalAlignment:'top'};
sh.getRange('A:A').format.columnWidth=11; sh.getRange('B:B').format.columnWidth=38; sh.getRange('C:C').format.columnWidth=24;
sh.getRange('D:D').format.columnWidth=22; sh.getRange('E:E').format.columnWidth=16; sh.getRange('F:F').format.columnWidth=76;
sh.getRange('G:G').format.columnWidth=53; sh.getRange('H:H').format.columnWidth=44;
sh.freezePanes.freezeRows(4);
sh.tables.add(`A4:H${4+rows.length}`,true,'CatalogoOfertas').style='TableStyleMedium2';
const sc=wb.worksheets.add('Contenido PDF');
sc.getRange('A1:D1').values=[['ID catálogo','PDF de origen','Página','Texto extraído del PDF']];
sc.getRange(`A2:D${contentRows.length+1}`).values=contentRows;
sc.getRange('A1:D1').format={fill:'#1B6C75',font:{name:'Aptos',size:10,bold:true,color:'#FFFFFF'},wrapText:true,rowHeight:28};
sc.getRange(`A2:D${contentRows.length+1}`).format={font:{name:'Aptos',size:10,color:'#23313A'},wrapText:true,verticalAlignment:'top'};
sc.getRange('A:A').format.columnWidth=14; sc.getRange('B:B').format.columnWidth=68; sc.getRange('C:C').format.columnWidth=10; sc.getRange('D:D').format.columnWidth=110;
sc.freezePanes.freezeRows(1); sc.tables.add(`A1:D${contentRows.length+1}`,true,'ContenidoPdf').style='TableStyleMedium2';
wb.recalculate();
await fs.mkdir(root,{recursive:true});
const png=await wb.render({sheetName:'Catálogo',range:`A1:F${4+rows.length}`,scale:1,format:'png'});
await fs.writeFile('work/catalog_preview.png',new Uint8Array(await png.arrayBuffer()));
const xlsx=await SpreadsheetFile.exportXlsx(wb); await xlsx.save(outPath);
const check=await wb.inspect({kind:'table',range:`Catálogo!A4:H${4+rows.length}`,include:'values',table_max_rows:20,table_max_cols:8});
await fs.writeFile('work/catalog_inspect.txt',check.ndjson,'utf8');
console.log(`Created ${outPath}; ${rows.length} catalogue rows; ${contentRows.length} PDF pages.`);
