import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'

export const imageLimits={count:4,bytes:16*1024*1024}
export const maxText=600000

// Une seule trame contient les instructions JSON et les octets des images.
// Aucun nom de fichier ou chemin du navigateur n'est utilisé sur le poste.
export function readImages(buf){
  const n=buf.indexOf(10)
  if(n<1||n>maxText||buf.length-n-1>imageLimits.bytes)throw Error('Envoi trop volumineux.')
  const b=JSON.parse(buf.toString('utf8',0,n))
  const sizes=b?.sizes
  if(b?.op!=='message'||typeof b.text!=='string'||!Array.isArray(sizes)||sizes.length<1||sizes.length>imageLimits.count)throw Error('Pièces jointes invalides.')
  let pos=n+1
  const files=sizes.map(size=>{
    if(!Number.isSafeInteger(size)||size<=0||size>buf.length-pos)throw Error('Image incomplète.')
    const bytes=buf.subarray(pos,pos+size)
    pos+=size
    const ext=extension(bytes)
    if(!ext)throw Error('Image invalide. Utilise une capture PNG, JPEG ou WebP.')
    return {bytes,ext}
  })
  if(pos!==buf.length)throw Error('Taille des images incohérente.')
  return {b,files}
}
function extension(b){
  if(b.length>44&&b.toString('hex',0,8)==='89504e470d0a1a0a'&&b.toString('ascii',12,16)==='IHDR'&&b.toString('ascii',b.length-8,b.length-4)==='IEND'){
    const w=b.readUInt32BE(16),h=b.readUInt32BE(20)
    if(w>0&&h>0&&w*h<=50000000)return 'png'
  }
  if(b.length>24&&b.toString('hex',0,3)==='ffd8ff'&&b.toString('hex',b.length-2)==='ffd9')return 'jpg'
  if(b.length>24&&b.toString('ascii',0,4)==='RIFF'&&b.readUInt32LE(4)===b.length-8&&b.toString('ascii',8,15)==='WEBPVP8')return 'webp'
  return null
}
export function storeImages(term,files,cfg){
  const base=term.options.pro&&cfg.secondImages?cfg.secondImages:cfg.runtime
  if(!term.images){
    if(!path.isAbsolute(base)||/[\x00-\x1f]/.test(base)||!fs.lstatSync(base).isDirectory())throw Error('Dossier des images indisponible.')
    const dir=fs.mkdtempSync(path.join(base,'.relais-'))
    term.images={dir,paths:[]}
    term.once('end',()=>{
      for(const file of term.images.paths)try{fs.unlinkSync(file)}catch{}
      try{fs.rmdirSync(dir)}catch{}
    })
  }
  return files.map(({bytes,ext})=>{
    const location=path.join(term.images.dir,'capture-'+randomUUID()+'.'+ext)
    fs.writeFileSync(location,bytes,{flag:'wx',mode:0o600})
    term.images.paths.push(location)
    return location
  })
}
