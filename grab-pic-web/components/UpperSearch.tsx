"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Turnstile } from "@marsidev/react-turnstile";
import Toast from "tdesign-mobile-react/es/toast";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { downloadImage } from "@/lib/download";

type Box = [number, number, number, number];
type Photo = { id: string; viewUrl: string; ticket?: string };
type Region = { id: string; box: Box };
type Match = {
  garment: string;
  photo: string;
  box: Box;
  viewUrl: string;
  previewUrl: string;
  ticket: string;
};
type Scan = { status: string; count: number };
export type PhotoScans = Record<string, Scan>;
type Status = { enabled: boolean; counts: Scan[] };
const labels: Record<string, string> = {
  pending: "待解析",
  queued: "排队中",
  running: "解析中",
  done: "已解析",
  no_upper: "未发现上装",
  failed: "解析失败",
};
const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

async function checked(url: string, init?: RequestInit) {
  const response = await apiFetch(url, init);
  if (!response.ok) throw new Error(String(response.status));
  return response;
}

export function UpperSettings({ album, onScans }: {
  album: string;
  onScans?: (scans: PhotoScans) => void;
}) {
  const url = `/api/albums/${album}/upper`;
  const [status, setStatus] = useState<Status>();
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let failedCount = 0;
    async function load() {
      try {
        const response = await checked(url + (onScans ? "/scans" : "/status"), { signal: abort.signal });
        const data = await response.json();
        if (abort.signal.aborted) return;
        const counts: Scan[] = onScans ? Object.values(data.scans) : data.counts;
        if (onScans) {
          onScans(data.scans);
          const failures = counts.filter(c => c.status === "failed").length;
          if (failures > failedCount) Toast.error(`有 ${failures} 张照片的服装扫描失败`);
          failedCount = failures;
        }
        setStatus({ enabled: data.enabled, counts });
        setLoadFailed(false);
        if (data.enabled && counts.some(c => ["running", "queued", "pending"].includes(c.status))) {
          timer = setTimeout(load, 3000);
        }
      } catch {
        if (!abort.signal.aborted) {
          setLoadFailed(true);
          Toast.error("上装设置加载失败");
        }
      }
    }
    void load();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [url, revision, onScans]);
  async function change(toggle: boolean) {
    if (saving || !status) return;
    setSaving(true);
    try {
      await checked(
        url + (toggle ? "/settings" : "/backfill"),
        toggle
          ? {
              method: "PUT",
              body: JSON.stringify({ enabled: !status?.enabled }),
            }
          : { method: "POST" },
      );
      if (toggle) setStatus({ ...status, enabled: !status.enabled });
      if (toggle) onScans?.({});
      refresh((v) => v + 1);
      window.dispatchEvent(new Event("upper-settings"));
    } catch {
      Toast.error("更新上装设置失败");
    } finally {
      setSaving(false);
    }
  }
  if (onScans) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <button type="button" role="switch" aria-checked={!!status?.enabled}
          disabled={!status || saving} onClick={() => change(true)}
          className="inline-flex items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-violet-500 disabled:opacity-60">
          开启服装找图
          <span aria-hidden="true" className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${status?.enabled ? "bg-violet-600" : "bg-zinc-400"}`}>
            <span className={`size-4 rounded-full bg-white transition-transform ${status?.enabled ? "translate-x-4" : ""}`} />
          </span>
        </button>
        {loadFailed && <Button variant="ghost" size="sm" onClick={() => refresh(v => v + 1)}>重试</Button>}
      </div>
    );
  }
  return (
    <section className="flex flex-wrap items-center gap-3">
      <strong>上装找图</strong>
      {status ? (
        <>
          <Button variant="outline" onClick={() => change(true)}>
            {status.enabled ? "关闭上装找图" : "开启上装找图"}
          </Button>
          {status.enabled && (
            <>
              <span aria-live="polite">
                {status.counts
                  .filter((c) => c.status !== "failed")
                  .map((c) => `${labels[c.status]} ${c.count}`)
                  .join(" · ")}
              </span>
              <Button variant="outline" onClick={() => change(false)}>
                补扫 / 重试
                {status.counts.some((c) => c.status === "failed") &&
                  `（${status.counts.find((c) => c.status === "failed")?.count} 张）`}
              </Button>
            </>
          )}
        </>
      ) : (
        <Button variant="outline" onClick={() => refresh((v) => v + 1)}>
          刷新
        </Button>
      )}
    </section>
  );
}

function frame([x, y, w, h]: Box) {
  return {
    left: x * 100 + "%",
    top: y * 100 + "%",
    width: w * 100 + "%",
    height: h * 100 + "%",
  };
}

export function UpperSearch({
  album,
  seed: initialSeed,
  owner = false,
}: {
  album: string;
  seed?: Photo;
  owner?: boolean;
}) {
  const router = useRouter();
  const [nextSeed, setNextSeed] = useState<Photo>();
  const seed = nextSeed || initialSeed;
  const base = `/api/albums/${album}/guest/upper`;
  const dialog = useRef<HTMLDialogElement>(null);
  const notify = (message: string) =>
    Toast.error({
      message,
      attach: () => (dialog.current?.open ? dialog.current : document.body),
    });
  const img = useRef<HTMLImageElement>(null);
  const drag = useRef<{ box: Box; mode: "draw" | "move" | "resize" }>({
    box: [0, 0, 1, 1],
    mode: "draw",
  });
  const [noUpper, setNoUpper] = useState(false);
  const start = useRef<[number, number] | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [source, setSource] = useState("");
  const [box, setBox] = useState<Box>([0, 0, 1, 1]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [state, setState] = useState("");
  const [results, setResults] = useState<Match[] | null>(null);
  const [active, setActive] = useState<Match>();
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [widget, setWidget] = useState(0);
  const [selected, setSelected] = useState("");
  const needsToken = !owner && !!siteKey;
  useEffect(() => {
    const abort = new AbortController();
    const load = async () => {
      try {
        setEnabled(
          await (
            await checked(base + "/enabled", { signal: abort.signal })
          ).json(),
        );
      } catch {
        if (!abort.signal.aborted) Toast.error("上装搜索状态加载失败");
      }
    };
    void load();
    window.addEventListener("upper-settings", load);
    return () => {
      abort.abort();
      window.removeEventListener("upper-settings", load);
    };
  }, [base]);
  useEffect(
    () => () => {
      if (source) URL.revokeObjectURL(source);
    },
    [source],
  );

  async function open(photo = initialSeed) {
    setNextSeed(photo);
    setResults(null);
    setActive(undefined);
    setSource("");
    setState("");
    setSelected("");
    setRegions([]);
    if (!dialog.current?.open) dialog.current?.showModal();
    if (!photo) return;
    try {
      const data = await (
        await checked(
          base +
            "/photos/" +
            photo.id +
            (photo.ticket ? "?ticket=" + photo.ticket : ""),
        )
      ).json();
      setRegions(data.regions);
      setState(data.status);
      if (data.status === "failed") notify("这张照片的上装解析失败");
      if (data.regions.length === 1) {
        setSelected(data.regions[0].id);
        if (!needsToken) await search(data.regions[0].id, photo);
      }
    } catch {
      notify("无法读取这张照片的上装");
    }
  }
  async function search(garment?: string, target = seed) {
    setBusy(true);
    try {
      const headers: Record<string, string> = {};
      if (needsToken) headers["X-Turnstile-Token"] = token;
      let response;
      if (target) {
        response = await checked(base + "/search", {
          method: "POST",
          headers,
          body: JSON.stringify({
            photo: target.id,
            garment: garment || selected,
            ticket: target.ticket,
          }),
        });
      } else {
        const image = img.current;
        if (!image?.naturalWidth) throw Error();
        const [x, y, w, h] = box;
        const width = w * image.naturalWidth,
          height = h * image.naturalHeight;
        const scale = Math.min(1, 1200 / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        canvas
          .getContext("2d")!
          .drawImage(
            image,
            x * image.naturalWidth,
            y * image.naturalHeight,
            width,
            height,
            0,
            0,
            canvas.width,
            canvas.height,
          );
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject()), "image/jpeg", 0.92),
        );
        const form = new FormData();
        form.append("file", blob, "upper.jpg");
        response = await checked(base + "/reference", {
          method: "POST",
          headers,
          body: form,
        });
      }
      const emptyCrop = response.status === 204;
      setNoUpper(emptyCrop);
      setResults(emptyCrop ? [] : await response.json());
    } catch {
      notify("上装搜索失败，请重试");
    } finally {
      setBusy(false);
      setWidget((v) => v + 1);
      setToken("");
    }
  }
  function point(e: React.PointerEvent<HTMLDivElement>): [number, number] {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    ];
  }
  if (!enabled) return null;
  return (
    <>
      <Button variant="outline" disabled={busy} onClick={() => open()}>
        {initialSeed ? "找相似上装" : "上传照片找上装"}
      </Button>
      <dialog
        aria-label="上装找图"
        ref={dialog}
        className="m-auto max-h-[90dvh] w-[min(92vw,48rem)] overflow-y-auto rounded-xl bg-white p-5 text-zinc-900 backdrop:bg-black/60"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {active ? "匹配照片" : results ? "上装相似的照片" : "选择上装"}
          </h2>
          <Button variant="outline" onClick={() => dialog.current?.close()}>
            关闭
          </Button>
        </div>
        {active ? (
          <>
            <div className="relative mx-auto w-fit">
              <img
                src={active.viewUrl}
                alt="匹配照片"
                className="block max-h-[65vh] max-w-full"
              />
            </div>
            <Button onClick={() => setActive(undefined)}>返回结果</Button>{" "}
            <Button
              onClick={() => {
                dialog.current?.close();
                router.push(`/albums/${album}/guest?${new URLSearchParams({photo: active.photo, garment: active.garment})}`);
              }}
            >
              从这张照片再找
            </Button>{" "}
            <Button
              onClick={() =>
                downloadImage(active.viewUrl, active.photo + ".jpg").catch(() =>
                  notify("下载失败"),
                )
              }
            >
              下载照片
            </Button>
          </>
        ) : results ? (
          <>
            <p>
              {results.length
                ? `找到 ${results.length} 张`
                : noUpper
                  ? "所选区域没有识别到上装，请重新框选"
                  : "暂无相似照片，可重新框选一件上衣"}
            </p>
            <div className="my-3 grid grid-cols-3 gap-2">
              {results.map((m) => (
                <button key={m.photo} onClick={() => setActive(m)}>
                  <img
                    src={m.previewUrl}
                    alt="查看匹配照片"
                    className="aspect-square w-full object-cover"
                  />
                </button>
              ))}
            </div>
            <Button onClick={() => setResults(null)}>重新选择</Button>
          </>
        ) : (
          <>
            {!seed && (
              <label>
                选择参考照片
                <input
                  className="block my-2"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (
                      file &&
                      !["image/jpeg", "image/png", "image/webp"].includes(
                        file.type,
                      )
                    ) {
                      notify("请选择 JPG、PNG 或 WebP 图片");
                      return;
                    }
                    if (file) {
                      setBox([0, 0, 1, 1]);
                      setSource(URL.createObjectURL(file));
                    }
                  }}
                />
              </label>
            )}
            {(source || seed) && (
              <>
                <p className="my-2 text-sm">
                  {seed
                    ? regions.length
                      ? "点选照片中的一件上装"
                      : state === "no_upper"
                        ? "未发现上装"
                        : state === "failed"
                          ? ""
                          : "上装解析中"
                    : "拖动框选上衣。拖动框内可移动，拖动右下角可调整大小。"}
                </p>
                <div
                  className="relative mx-auto w-fit max-w-full touch-none"
                  onPointerDown={(e) => {
                    if (!seed) {
                      start.current = point(e);
                      const [x, y] = start.current;
                      const inside =
                        x >= box[0] &&
                        y >= box[1] &&
                        x <= box[0] + box[2] &&
                        y <= box[1] + box[3];
                      const resize = (e.target as Element).hasAttribute(
                        "data-resize",
                      );
                      drag.current = {
                        box,
                        mode: resize
                          ? "resize"
                          : inside && (box[2] < 1 || box[3] < 1)
                            ? "move"
                            : "draw",
                      };
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }
                  }}
                  onPointerMove={(e) => {
                    if (start.current) {
                      const [a, b] = start.current,
                        [x, y] = point(e);
                      const { mode, box: initial } = drag.current;
                      const [left, top, w, h] = initial;
                      if (mode === "move") {
                        setBox([
                          Math.min(1 - w, Math.max(0, left + x - a)),
                          Math.min(1 - h, Math.max(0, top + y - b)),
                          w,
                          h,
                        ]);
                        return;
                      }
                      if (mode === "resize") {
                        setBox([
                          left,
                          top,
                          Math.min(1 - left, Math.max(0.01, w + x - a)),
                          Math.min(1 - top, Math.max(0.01, h + y - b)),
                        ]);
                        return;
                      }
                      if (Math.abs(a - x) > 0.01 && Math.abs(b - y) > 0.01)
                        setBox([
                          Math.min(a, x),
                          Math.min(b, y),
                          Math.abs(a - x),
                          Math.abs(b - y),
                        ]);
                    }
                  }}
                  onPointerUp={() => {
                    start.current = null;
                  }}
                  onPointerCancel={() => {
                    start.current = null;
                  }}
                >
                  <img
                    ref={img}
                    alt="选择上衣"
                    draggable={false}
                    src={seed?.viewUrl || source}
                    onError={() => notify("图片读取失败")}
                    className="block max-h-[56vh] max-w-full"
                  />
                  {seed ? (
                    regions.map((r, i) => (
                      <button
                        key={r.id}
                        aria-label={`选择上装 ${i + 1}`}
                        style={frame(r.box)}
                        className={`absolute rounded border-2 border-white outline-2 outline-violet-600 ${selected === r.id ? "bg-violet-500/30" : ""}`}
                        onClick={() => {
                          setSelected(r.id);
                          if (!needsToken) void search(r.id);
                        }}
                        disabled={busy}
                      />
                    ))
                  ) : (
                    <span
                      className="pointer-events-none absolute border-2 border-white outline-2 outline-violet-600"
                      style={frame(box)}
                    >
                      <span
                        data-resize
                        className="pointer-events-auto absolute bottom-0 right-0 size-5 cursor-se-resize rounded-sm border-2 border-white bg-violet-600"
                      />
                    </span>
                  )}
                </div>
              </>
            )}
            {needsToken && (
              <Turnstile
                key={widget}
                siteKey={siteKey!}
                onSuccess={setToken}
                onExpire={() => setToken("")}
                onError={() => {
                  setToken("");
                  notify("人机验证失败");
                }}
              />
            )}
            <Button
              className="mt-4"
              disabled={
                busy || (needsToken && !token) || (seed ? !selected : !source)
              }
              onClick={() => search()}
            >
              {busy ? "搜索中" : "搜索相似照片"}
            </Button>
          </>
        )}
      </dialog>
    </>
  );
}
