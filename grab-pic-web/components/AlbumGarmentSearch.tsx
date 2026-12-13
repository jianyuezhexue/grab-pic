"use client";

import { useEffect, useRef, useState } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import Toast from "tdesign-mobile-react/es/toast";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";

type Box = [number, number, number, number];
type Region = { id: string; box: Box };
type Photo = { id: string; garment?: string; ticket?: string };
export type GarmentSeed = { photo: string; garment: string; ticket?: string };
export type GarmentMatch = { garment: string; photo: string; box: Box; ticket: string; viewUrl: string };

async function readRegions(album: string, photo: string, ticket: string | undefined, signal: AbortSignal) {
  const url = `/api/albums/${album}/guest/upper/photos/${photo}`;
  const response = await apiFetch(ticket ? url + "?ticket=" + encodeURIComponent(ticket) : url, {signal});
  if (!response.ok) throw Error();
  return await response.json() as {regions: Region[]; status: string};
}

export function useGarmentPicker(album: string, photo: Photo | null, enabled?: boolean) {
  const [selection, setSelection] = useState<{photo: Photo; regions: Region[]}>();
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setSelection(undefined);
    setBusy(false);
    if (!photo || enabled !== undefined) return;
    const controller = new AbortController();
    setAvailable(false);
    apiFetch(`/api/albums/${album}/guest/upper/enabled`, {signal: controller.signal})
      .then(async response => {
        if (!response.ok) throw Error();
        const value = await response.json();
        if (!controller.signal.aborted) setAvailable(value);
      }).catch(() => { if (!controller.signal.aborted) Toast.error("上装搜索状态加载失败"); });
    return () => controller.abort();
  }, [album, photo, enabled]);
  useEffect(() => () => request.current?.abort(), [album, photo]);

  async function choose(onSelect?: (seed: GarmentSeed) => void) {
    if (!photo || busy) return;
    if (onSelect && photo.garment) {
      onSelect({photo: photo.id, garment: photo.garment, ticket: photo.ticket});
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const { regions, status } = await readRegions(album, photo.id, photo.ticket, controller.signal);
      if (controller.signal.aborted) return;
      if (onSelect && regions.length === 1) onSelect({photo: photo.id, garment: regions[0].id, ticket: photo.ticket});
      else if (regions.length) setSelection({photo, regions});
      else if (status === "failed") Toast.error("这张照片的上装解析失败");
      else Toast(status === "no_upper" || status === "done" ? "这张照片中未发现上装" : "上装解析中，请稍后再试");
    } catch {
      if (!controller.signal.aborted) Toast.error("无法读取上装，请重试");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return {available: enabled ?? available, busy, choose, hideRegions: () => setSelection(undefined), regions: selection?.photo === photo ? selection?.regions : undefined};
}

export function GarmentChoices({regions, onSelect}: {regions?: Region[]; onSelect: (id: string) => void}) {
  return regions?.map(({id, box: [x,y,w,h]}, i) => <button key={id} aria-label={`选择上装 ${i+1}`}
    className="absolute z-10 rounded border-2 border-white bg-violet-500/15 outline-2 outline-violet-600 hover:bg-violet-500/35"
    style={{left:x*100+"%", top:y*100+"%", width:w*100+"%", height:h*100+"%"}} onClick={() => onSelect(id)} />);
}

export function AlbumGarmentSearch({album, seed, onMatches}: {
  album: string; seed: GarmentSeed; onMatches: (items: GarmentMatch[]) => void;
}) {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const [token, setToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"waiting" | "searching" | "done" | "failed">("waiting");
  useEffect(() => {
    if (key && !token) return;
    const controller = new AbortController();
    setStatus("searching");
    async function run() {
      try {
        const response = await apiFetch(`/api/albums/${album}/guest/upper/search`, {
          method: "POST", body: JSON.stringify(seed), signal: controller.signal,
          headers: token ? {"X-Turnstile-Token": token} : {},
        });
        if (!response.ok) throw Error();
        const matches: GarmentMatch[] = await response.json();
        if (controller.signal.aborted) return;
        onMatches(matches);
        setStatus("done");
      } catch {
        if (!controller.signal.aborted) { setStatus("failed"); Toast.error("上装搜索失败，请重试"); }
      }
    }
    const timer = setTimeout(run, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [album, seed, onMatches, key, token, attempt]);

  return <div aria-live="polite">
    {status === "waiting" && key && <Turnstile key={attempt} siteKey={key} onSuccess={setToken}
      onError={() => { setStatus("failed"); Toast.error("人机验证失败"); }} />}
    {status === "searching" && "正在按所选上装搜索…"}
    {status === "failed" && <Button variant="outline" onClick={() => {setToken(""); setStatus("waiting"); setAttempt(n => n+1);}}>重试</Button>}
  </div>;
}
