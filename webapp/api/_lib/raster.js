import {fromArrayBuffer} from 'geotiff';
import {fetchT} from './util.js';
export async function readRaster(url,{crosswalk,scale=1}={}){
 const r=await fetchT(url,{},16000);if(!r.ok)throw Error('Raster HTTP '+r.status);
 if(!/tiff/i.test(r.headers.get('content-type')||''))throw Error('Provider did not return a numeric TIFF');
 const b=await r.arrayBuffer();if(b.byteLength>8e6)throw Error('Raster exceeds size limit');
 const t=await fromArrayBuffer(b),i=await t.getImage(),W=i.getWidth(),H=i.getHeight();
 if(i.getSamplesPerPixel()!==1||W*H>1e6)throw Error('Unsupported raster dimensions');
 const [raw]=await i.readRasters(),[w,s,e,n]=i.getBoundingBox(),nodata=i.getGDALNoData();
 const data=Array.from(raw,v=>v===nodata||!Number.isFinite(v)?null:crosswalk?(crosswalk[v]??null):v/scale);
 if(!data.some(v=>v!=null))throw Error('No numeric raster coverage');
 return {w,s,e,n,W,H,res:(e-w)/W,resY:(n-s)/H,data};
}
