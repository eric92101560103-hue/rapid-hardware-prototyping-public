import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { Product, ProductPhoto } from '@/radar-api'

export function Thumbnail({photo}:{photo?:ProductPhoto}) {
  const [failed,setFailed]=useState('')
  if (!photo || failed===photo.url) return null
  return <img className="referenceThumb" src={photo.url} alt={photo.alt} referrerPolicy="no-referrer" loading="lazy" onError={()=>setFailed(photo.url)}/>
}

export function PhotoDetail({item}:{item:Product}) {
  const photo=item.photo
  const source=item.key || photo?.sourceUrl
  const [failed,setFailed]=useState('')
  if (!source?.startsWith('https://')) return null
  return <div className="referencePhoto">
    {photo && failed!==photo.url ? <Dialog><DialogTrigger asChild><button aria-label={'放大海外參考品主圖 · '+item.name}>
      <img src={photo.url} alt={photo.alt} referrerPolicy="no-referrer" onError={()=>setFailed(photo.url)}/></button></DialogTrigger>
      <DialogContent><DialogTitle>{item.name}</DialogTitle><DialogDescription>海外參考品主圖</DialogDescription>
        <img className="max-h-[65vh] w-full object-contain" src={photo.url} alt={photo.alt} referrerPolicy="no-referrer"/>
        <a href={photo.sourceUrl} target="_blank" rel="noreferrer">查看圖片來源 ↗</a>
      </DialogContent></Dialog> : <small>暫無可顯示的主圖</small>}
    <a href={source} target="_blank" rel="noreferrer">海外參考品 · 原商品頁 ↗</a>
  </div>
}
