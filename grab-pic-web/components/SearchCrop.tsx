"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { RotateCcw } from "lucide-react";
import Toast from "tdesign-mobile-react/es/toast";

export type CropHandle = { exportImage(): Promise<File> };

export function SearchCrop({ file, face, cropRef, onReady }: {
  file: File;
  face: boolean;
  cropRef: Ref<CropHandle>;
  onReady: (ready: boolean) => void;
}) {
  const [source, setSource] = useState("");
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const pixels = useRef<Area | null>(null);
  const image = useRef<React.RefObject<HTMLImageElement> | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useImperativeHandle(cropRef, () => ({
    async exportImage() {
      const area = pixels.current;
      const img = image.current?.current;
      if (!area || !img?.naturalWidth) throw new Error("图片尚未就绪");
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1200 / Math.max(area.width, area.height));
      canvas.width = Math.max(1, Math.round(area.width * scale));
      canvas.height = Math.max(1, Math.round(area.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("无法截取图片");
      ctx.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        (value) => value ? resolve(value) : reject(new Error("无法截取图片")), "image/jpeg", 0.92));
      return new File([blob], face ? "face.jpg" : "upper.jpg", { type: "image/jpeg" });
    },
  }), [face]);

  return <div className="space-y-3">
    <div className="relative aspect-[5/4] overflow-hidden rounded-xl bg-zinc-950">
      {source && <Cropper image={source} crop={crop} zoom={zoom} maxZoom={12}
        aspect={face ? 1 : 4 / 5} onCropChange={setCrop} onZoomChange={setZoom}
        setImageRef={(ref) => { image.current = ref; }}
        mediaProps={{ alt: "待裁剪的参考照片", onError: () => { onReady(false); Toast.error("无法读取图片，请更换照片"); } }}
        onCropAreaChange={(_, area) => { pixels.current = area; onReady(true); }}
      />}
    </div>
    <div className="flex items-center gap-3 text-xs text-zinc-600 dark:text-zinc-300">
      <label htmlFor="crop-zoom">缩放</label>
      <input id="crop-zoom" className="min-w-0 flex-1 accent-violet-600" type="range" min="1" max="12" step=".01"
        value={zoom} onChange={e => setZoom(e.target.valueAsNumber)} />
      <output className="w-9 tabular-nums">{zoom.toFixed(1)}×</output>
      <button aria-label="重置裁剪" title="重置裁剪" onClick={() => { setCrop({ x: 0, y: 0 }); setZoom(1); }}><RotateCcw size={16}/></button>
    </div>
  </div>;
}
