import { test, expect } from 'vitest';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';
import { editPdf, type EditorItem } from './pdfEditor';
const item: EditorItem={id:1,kind:'text',text:'Styled text',page:1,x:10,y:10,width:80,height:30,fontSize:18,textColor:'#cc2200'};
async function source(){const pdf=await PDFDocument.create();pdf.addPage([400,600]);return pdf.save();}
for(const family of ['Helvetica','Times','Courier'] as const)test(`exports ${family} bold italic font`,async()=>{
 const saved=await PDFDocument.load(await editPdf(await source(),[{...item,fontFamily:family,bold:true,italic:true}]));
 const fonts=saved.getPage(0).node.Resources()!.lookup(PDFName.of('Font'),PDFDict);
 const names=fonts.values().map(ref=>saved.context.lookup(ref,PDFDict).get(PDFName.of('BaseFont'))?.toString());
 expect(names).toContain('/'+({Helvetica:'Helvetica-BoldOblique',Times:'Times-BoldItalic',Courier:'Courier-BoldOblique'})[family]);
});
test('rejects invalid sizes, colors and overflow instead of clipping text',async()=>{
 const bytes=await source();
 for(const fontSize of [0,NaN,145])await expect(editPdf(bytes,[{...item,fontSize}])).rejects.toThrow('Font size');
 await expect(editPdf(bytes,[{...item,textColor:'red'}])).rejects.toThrow('color');
 await expect(editPdf(bytes,[{...item,width:1}])).rejects.toThrow('does not fit');
});
