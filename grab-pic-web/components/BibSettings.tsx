"use client";

import { useEffect, useRef, useState } from "react";
import Toast from "tdesign-mobile-react/es/toast";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";

export type BibCounts = Record<string, number>;
type Status = {
  photoCounts: BibCounts;
  enabled: boolean; total: number; completed: number; empty: number;
  failed: number; detections: number; numbers: number;
};
type Mark = { id: string; number: string; confidence: number | null; box: number[] | null; source: string };
type Detail = { status: string; edited: boolean; marks: Mark[] };

async function checked(url: string, init?: RequestInit) {
  const response = await apiFetch(url, init);
  if (!response.ok) throw new Error(String(response.status));
  return response;
}

export function BibSettings({album, onCounts, revision = 0}: {
  album: string; onCounts?: (counts: BibCounts | null) => void; revision?: number;
}) {
  const base = `/api/albums/${album}/bib`;
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [refresh, reload] = useState(0);
  const failures = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const data: Status = await (await checked(base + (onCounts ? "/status?includePhotos=true" : "/status"), {signal:controller.signal})).json();
        if (controller.signal.aborted) return;
        setStatus(data);
        onCounts?.(data.enabled ? data.photoCounts : null);
        setRetry(false);
        if (data.failed > failures.current) Toast.error(`有 ${data.failed} 张照片的号码牌识别失败，请重试`);
        failures.current = data.failed;
        if (data.enabled && data.completed + data.failed < data.total) timer = setTimeout(load, 5000);
      } catch {
        if (!controller.signal.aborted) {
          setRetry(true);
          Toast.error("号码牌设置加载失败");
        }
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [base, onCounts, refresh, revision]);

  async function change(backfill: boolean) {
    if (!status || busy) return;
    setBusy(true);
    try {
      await checked(base+(backfill ? "/backfill" : "/settings"), backfill ? {method:"POST"} : {
        method:"PUT", body:JSON.stringify({enabled:!status.enabled}),
      });
      if (!backfill) {
        setStatus({...status,enabled:!status.enabled});
        onCounts?.(status.enabled ? null : {});
      }
      reload(n=>n+1);
    } catch {
      Toast.error("号码牌设置未保存，请重试");
    } finally { setBusy(false); }
  }

  return <section className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
    <button type="button" role="switch" aria-checked={!!status?.enabled}
      className="inline-flex items-center gap-2 rounded font-medium focus-visible:outline-2 focus-visible:outline-violet-500 disabled:opacity-60"
      disabled={!status || busy} onClick={()=>change(false)}>
      号码牌找图
      <span aria-hidden className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 ${status?.enabled ? "bg-violet-600" : "bg-zinc-400"}`}>
        <span className={`size-4 rounded-full bg-white transition-transform ${status?.enabled ? "translate-x-4" : ""}`}/>
      </span>
    </button>
    {retry ? <Button size="sm" variant="outline" onClick={()=>reload(n=>n+1)}>重试</Button> :
      !onCounts && status?.enabled && <>
        <span aria-live="polite" className="text-zinc-500 tabular-nums">
          已处理 {status.completed} / {status.total} 张 · 识别 {status.detections} 个号码牌 · 去重后 {status.numbers} 个号码 · 未发现号码牌 {status.empty} 张
        </span>
        <Button variant="outline" size="sm" disabled={busy} onClick={()=>change(true)}>补扫 / 重试</Button>
        <span className="text-xs text-zinc-500">游客只能按号码查找公开照片</span>
      </>}
  </section>;
}

export function useBibEditor(album: string, photo?: string) {
  const [detail, setDetail] = useState<Detail>();
  const [revision, reload] = useState(0);
  const [retry, setRetry] = useState(false);
  const [busy, setBusy] = useState(false);
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState<string>();
  const base = `/api/albums/${album}/bib/photos/${photo}`;
  const [displayed, setDisplayed] = useState(base);
  if (displayed !== base) {
    setDisplayed(base);
    setDetail(undefined);
    setEditing(undefined);
    setValue("");
    setRetry(false);
  }
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const data: Detail = await (await checked(base,{signal:controller.signal})).json();
        if (controller.signal.aborted) return;
        setRetry(false);
        setDetail(data);
        if (data.status === "failed") Toast.error("号码牌识别失败，可手动添加或在相册中重试");
        if (["queued","running"].includes(data.status)) timer = setTimeout(load,3000);
      } catch {
        if (!controller.signal.aborted) {
          setRetry(true);
          Toast.error("号码牌加载失败");
        }
      }
    }
    if (photo) void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [base, photo, revision]);

  async function save(remove?: string) {
    if (busy) return;
    const number = value.trim();
    if (!remove && !/^(?=.*[0-9])[A-Za-z0-9]{1,24}$/.test(number)) {
      Toast.error("请输入 1 到 24 位字母或数字，至少包含一个数字");
      return;
    }
    setBusy(true);
    const id = remove || editing;
    try {
      await checked(base+(id ? "/"+id : ""), {
        method:remove ? "DELETE" : editing ? "PUT" : "POST",
        body:remove ? undefined : JSON.stringify({number}),
      });
      setValue("");
      setEditing(undefined);
      reload(n=>n+1);
    } catch (error) {
      Toast.error(error instanceof Error && error.message==="409" ? "号码已存在或照片正在识别" : "号码牌修改失败，请重试");
    } finally { setBusy(false); }
  }

  async function rescan() {
    setBusy(true);
    try {
      await checked(base+"/rescan", {method:"POST"});
      setDetail(undefined);
      reload(n=>n+1);
    } catch {
      Toast.error("无法重新识别，请刷新后重试");
    } finally { setBusy(false); }
  }

  const boxes = detail?.marks.map(({id,box,number})=>box && <div key={id}
    className="pointer-events-none absolute rounded border-2 border-amber-400"
    style={{left:box[0]*100+"%",top:box[1]*100+"%",width:box[2]*100+"%",height:box[3]*100+"%"}}>
    <span className="absolute bottom-full rounded bg-amber-300 px-1 text-xs font-semibold text-black">{number}</span>
  </div>);
  const panel = <section className="flex flex-wrap items-center gap-3 p-4 text-sm text-white">
    <strong>号码牌</strong>
    {retry ? <button onClick={()=>reload(n=>n+1)}>重试</button> :
      !detail || ["running","queued"].includes(detail.status) ? "识别中…" : <>
      {detail.marks.length===0 && detail.status==="no_bib" && <span>未发现号码牌</span>}
      {detail.marks.map(mark=><div key={mark.id} className="inline-flex items-center gap-2 rounded-lg bg-zinc-800 px-3 py-2">
        <strong>{mark.number}</strong>
        <span className="text-xs text-zinc-300">{mark.source==="manual" ? "人工" : Math.round((mark.confidence??0)*100)+"%"}</span>
        <button disabled={busy} onClick={()=>{setEditing(mark.id);setValue(mark.number);}}>编辑</button>
        <button disabled={busy} aria-label={"删除号码 "+mark.number} onClick={()=>save(mark.id)}>删除</button>
      </div>)}
      <form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();void save();}}>
        <input aria-label="参赛号码" value={value} onChange={e=>setValue(e.target.value)} placeholder="参赛号码"
          className="w-32 rounded-lg bg-zinc-800 px-3 py-2 uppercase focus:outline-2 focus:outline-amber-300"/>
        <Button size="sm" disabled={busy}>{editing ? "保存号码" : "添加号码"}</Button>
        {editing && <button type="button" onClick={()=>{setEditing(undefined);setValue("");}}>取消</button>}
      </form>
      {!detail.edited && <button disabled={busy} onClick={rescan}>{detail.status==="failed" ? "重试" : "重新识别"}</button>}
    </>}
  </section>;
  return {boxes,panel,revision};
}
