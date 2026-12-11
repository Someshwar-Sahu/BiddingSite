import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import sharp from 'sharp';
import {BillingSettingsError} from './settings-history.js';

const uploadLimit=5*1024*1024;
const storedLimit=256*1024;
const edgeLimit=4096;
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);

function inputFormat(bytes:Buffer) {
  if (bytes.subarray(0,8).equals(pngSignature)) return 'png';
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'jpeg';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'webp';
  throw new BillingSettingsError('Choose a PNG, JPEG, or WebP image.');
}

/** A decoder may recover the pixels before noticing damaged trailing chunks. */
function validatePngStructure(bytes:Buffer) {
  const invalid=()=>new BillingSettingsError('The PNG image is malformed or incomplete.');
  let offset=pngSignature.length;
  let hasImageData=false;
  while (bytes.length-offset>=12) {
    const length=bytes.readUInt32BE(offset);
    if (length>bytes.length-offset-12) throw invalid();
    const type=bytes.toString('latin1',offset+4,offset+8);
    const first=offset===pngSignature.length;
    const checksumOffset=offset+8+length;
    const end=checksumOffset+4;
    if (!/^[A-Za-z]{4}$/.test(type) || first!==(type==='IHDR') || (first && length!==13) ||
        crc32(bytes.subarray(offset+4,checksumOffset))!==bytes.readUInt32BE(checksumOffset))
      throw invalid();
    if (type==='IDAT' && length>0) hasImageData=true;
    if (type==='IEND') {
      if (length!==0 || end!==bytes.length || !hasImageData) throw invalid();
      return;
    }
    offset=end;
  }
  throw invalid();
}

export async function validateBillingLogo(input:unknown) {
  if (typeof input!=='string' || !input) throw new BillingSettingsError('Choose a logo image to upload.');
  if (input.length>Math.ceil(uploadLimit/3)*4) throw new BillingSettingsError('Choose a logo no larger than 5 MB.',413);
  const source=Buffer.from(input,'base64');
  if (source.length>uploadLimit) throw new BillingSettingsError('Choose a logo no larger than 5 MB.',413);
  if (source.toString('base64')!==input) throw new BillingSettingsError('The logo upload is malformed.');
  const format=inputFormat(source);
  if (format==='png') validatePngStructure(source);

  try {
    const options={failOn:'warning',limitInputPixels:edgeLimit*edgeLimit,pages:1} as const;
    const image=sharp(source,options);
    const metadata=await image.metadata();
    if (!metadata.width || !metadata.height || metadata.format!==format) throw new BillingSettingsError('The logo image is malformed.');
    if (metadata.width>edgeLimit || metadata.height>edgeLimit)
      throw new BillingSettingsError('Logo dimensions must be no larger than 4096 × 4096 pixels.');
    const resize=(edge:number)=>({width:edge,height:edge,fit:'inside',withoutEnlargement:true} as const);
    const pngOptions={compressionLevel:9,adaptiveFiltering:true};
    let png=await image.timeout({seconds:8}).rotate().resize(resize(1024)).toColourspace('srgb').png(pngOptions).toBuffer();
    for (const edge of [768,512,384,256,192]) {
      if (png.length<=storedLimit) break;
      png=await sharp(png,options).timeout({seconds:4}).resize(resize(edge)).png(pngOptions).toBuffer();
    }
    if (png.length>storedLimit) throw new BillingSettingsError('The logo could not be optimized. Try a simpler image.');
    return {png,digest:createHash('sha256').update(png).digest('hex')};
  } catch (error) {
    if (error instanceof BillingSettingsError) throw error;
    if (error instanceof Error && /pixel limit|exceeds.*pixels/i.test(error.message))
      throw new BillingSettingsError('Logo dimensions must be no larger than 4096 × 4096 pixels.');
    throw new BillingSettingsError('The logo image could not be decoded. Choose a valid PNG, JPEG, or WebP file.');
  }
}
