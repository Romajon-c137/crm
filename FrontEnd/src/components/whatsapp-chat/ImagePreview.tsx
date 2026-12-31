"use client";
import { ChatAvatar } from "./ChatAvatar";
import { useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog,DialogContent,DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
export function ImagePreview({src,name,avatar}:{src:string;name?:string|null;avatar?:boolean}){
 const t=useTranslations("chat.whatsapp");
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
 async function download(){
  setBusy(true);
  try{
   const response=await fetch(src,{credentials:"omit"});
   if(!response.ok)throw new Error();
   const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement("a");
   link.href=url;link.download=name||"image";link.click();
   setTimeout(()=>URL.revokeObjectURL(url),10000);
  }catch{toast.error(t("downloadHint"));}
  finally{setBusy(false);}
 }
 return <>
  <button type="button" onClick={()=>setOpen(true)} aria-label={t("viewImage")} className="block">
   {avatar ? <ChatAvatar src={src} /> : (
     // eslint-disable-next-line @next/next/no-img-element
     <img referrerPolicy="no-referrer" src={src} alt={name||t("attachment")} loading="lazy" className="mb-1 max-h-64 max-w-full rounded-lg object-cover" />
   )}
  </button>
  <Dialog open={open} onOpenChange={setOpen}><DialogContent aria-describedby={undefined} className="max-w-3xl">
   <DialogTitle className="truncate pr-6">{name||t("attachment")}</DialogTitle>
   {/* eslint-disable-next-line @next/next/no-img-element */}
   <img referrerPolicy="no-referrer" src={src} alt={name||t("attachment")} className="max-h-[65dvh] w-full object-contain"/>
   <div className="flex gap-2"><Button disabled={busy} onClick={()=>void download()}><Download size={16}/>{t("download")}</Button><Button asChild variant="outline"><a href={src} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>{t("openFile")}</a></Button></div>
  </DialogContent></Dialog>
 </>;
}
