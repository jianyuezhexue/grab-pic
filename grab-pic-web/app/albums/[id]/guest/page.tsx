"use client";
import { brandName } from "@/lib/brand";
import { SearchCrop, type CropHandle } from "@/components/SearchCrop";
import { AlbumGarmentSearch, GarmentChoices, useGarmentPicker, type GarmentSeed, type GarmentMatch } from "@/components/AlbumGarmentSearch";

import { useEffect, useState, useRef, useCallback } from "react";
import { useParams } from "next/navigation";
import { Turnstile } from "@marsidev/react-turnstile";
import Toast from "tdesign-mobile-react/es/toast";
import "tdesign-mobile-react/es/toast/style/index.css";
import { readErrorMessage } from "@/lib/errorMessage";
import { Button } from "@/components/ui/button";
import {
	ScanFace,
	Hash,
	Shirt,
	Upload,
	Loader2,
	Image as ImageIcon,
	Video,
	Images,
	UserSearch,
	X,
	Download,
	Check,
	CheckSquare,
	Maximize2,
	ChevronLeft,
	ChevronRight,
} from "lucide-react";
import JSZip from "jszip";
import { fetchImageAsBlob, downloadImage } from "@/lib/download";

interface Photo {
	id: string;
	viewUrl: string;
	previewUrl?: string;
	photographerName?: string;
	isPublic: boolean;
	processed: boolean;
	ticket?: string;
	garment?: string;
}

const DEFAULT_MATCH_THRESHOLD = 0.55;
const photoActionClass = "flex min-h-24 flex-col items-center justify-center gap-3 rounded-xl border border-zinc-200 bg-white px-2 text-sm font-semibold hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-600 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:bg-zinc-700";

export default function GuestWelcomePage() {
	const params = useParams<{ id: string }>();
	const albumId = params?.id || "";
	const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
	const isTurnstileEnabled = Boolean(turnstileSiteKey);
	const allowPhotoUpload = process.env.NEXT_PUBLIC_GUEST_PHOTO_UPLOAD !== "false";
	const uploadRef = useRef<HTMLInputElement>(null);
	const captureRef = useRef<HTMLInputElement>(null);

	const [albumTitle, setAlbumTitle] = useState("");
	const [publicPhotos, setPublicPhotos] = useState<Photo[]>([]);
	const [matchedPhotos, setMatchedPhotos] = useState<Photo[]>([]);

	const appending = useRef(false);
	const resultsRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (appending.current) { appending.current = false; return; }
		if (matchedPhotos.length && window.matchMedia("(max-width: 1023px)").matches) resultsRef.current?.scrollIntoView({ block: "start" });
	}, [matchedPhotos]);

	const [isLoading, setIsLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);

	const [referenceFile, setReferenceFile] = useState<File | null>(null);
	const [seed, setSeed] = useState<(GarmentSeed & {match_threshold: number}) | null>(() => {
		if (typeof window === "undefined") return null;
		const params = new URLSearchParams(window.location.search);
		const photo = params.get("photo");
		const garment = params.get("garment");
		return photo && garment ? {photo, garment, match_threshold: DEFAULT_MATCH_THRESHOLD} : null;
	});
	const [mode, setMode] = useState<"face" | "upper" | "bib">(seed ? "upper" : "face");
	const [bibEnabled, setBibEnabled] = useState(false);
	const [bibInput, setBibInput] = useState("");
	const [bibResult, setBibResult] = useState<{number:string; next?:string} | null>(null);
	const [upperEnabled, setUpperEnabled] = useState(false);
	const [cropReady, setCropReady] = useState(false);
	const cropRef = useRef<CropHandle>(null);
	const cameraRequest = useRef(0);
	const face = mode === "face";
	const [matchThreshold, setMatchThreshold] = useState(DEFAULT_MATCH_THRESHOLD);
	const [isSearching, setIsSearching] = useState(false);

	const [fullScreenPhoto, setFullScreenPhoto] = useState<Photo | null>(null);
	const picker = useGarmentPicker(albumId, fullScreenPhoto, upperEnabled);

	useEffect(() => {
		const url = new URL(window.location.href);
		const photo = url.searchParams.get("photo");
		const garment = url.searchParams.get("garment");
		if (photo && garment) {
			url.searchParams.delete("photo");
			url.searchParams.delete("garment");
			window.history.replaceState(window.history.state, "", url);
		}
	}, [albumId]);

	const showGarmentMatches = useCallback((items: GarmentMatch[]) => {
		setMatchedPhotos(items.map(item => ({...item, id: item.photo, processed: true, isPublic: publicPhotos.some(p => p.id === item.photo)})));
		if (!items.length) Toast("没有找到相似上装");
	}, [publicPhotos]);

	const [fullScreenList, setFullScreenList] = useState<Photo[]>([]);
	const [isGuestSelecting, setIsGuestSelecting] = useState(false);
	const [guestSelectedIds, setGuestSelectedIds] = useState<string[]>([]);
	const [isDownloadingZip, setIsDownloadingZip] = useState(false);

	const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
	const [turnstileWidgetKey, setTurnstileWidgetKey] = useState(0);

	const [isCameraOpen, setIsCameraOpen] = useState(false);
	const videoRef = useRef<HTMLVideoElement>(null);
	const streamRef = useRef<MediaStream | null>(null);

	useEffect(() => {
		const fetchAlbumDetails = async () => {
			try {
				const res = await fetch(`/api/albums/${albumId}/guest/details`);
				if (!res.ok) throw new Error("相册不存在或未公开");

				const data = await res.json();
				setAlbumTitle(data.title);
				setPublicPhotos(data.publicPhotos || []);
			} catch {
				setLoadFailed(true);
				Toast.error("相册不存在或暂时无法访问。");
			} finally {
				setIsLoading(false);
			}
		};
		if (albumId) fetchAlbumDetails();
	}, [albumId]);

	useEffect(() => {
		const controller = new AbortController();
		fetch(`/api/albums/${albumId}/guest/bib/enabled`, {signal:controller.signal})
			.then(async response => {
				if (!response.ok) throw Error();
				setBibEnabled(await response.json());
			})
			.catch(() => { if (!controller.signal.aborted) Toast.error("号码牌设置读取失败"); });
		fetch(`/api/albums/${albumId}/guest/upper/enabled`, { signal: controller.signal })
			.then(async response => {
				if (!response.ok) throw Error();
				setUpperEnabled(await response.json());
			})
			.catch(() => { if (!controller.signal.aborted) Toast.error("服饰搜索状态读取失败"); });
		return () => controller.abort();
	}, [albumId]);

	useEffect(() => {
		if (isCameraOpen && videoRef.current && streamRef.current) {
			videoRef.current.srcObject = streamRef.current;
		}
	}, [isCameraOpen]);

	const stopCamera = useCallback(() => {
		cameraRequest.current++;
		if (streamRef.current) {
			streamRef.current.getTracks().forEach((track) => track.stop());
			streamRef.current = null;
		}
		setIsCameraOpen(false);
	}, []);

	useEffect(() => {
		return () => stopCamera();
	}, [stopCamera]);

	const startDesktopCamera = async () => {
		const request = ++cameraRequest.current;
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: face ? "user" : "environment" },
				audio: false,
			});
			if (cameraRequest.current !== request) { stream.getTracks().forEach(track => track.stop()); return; }
			streamRef.current = stream;
			setIsCameraOpen(true);
		} catch (err) {
			if (request !== cameraRequest.current) return;
			console.error("Error accessing camera:", err);
			Toast.error(
				"无法使用摄像头，请检查相机权限。",
			);
		}
	};

	const takeDesktopPhoto = () => {
		if (!videoRef.current?.videoWidth) { Toast.error("摄像头尚未就绪"); return; }
		const request = cameraRequest.current;
		const canvas = document.createElement("canvas");
		canvas.width = videoRef.current.videoWidth;
		canvas.height = videoRef.current.videoHeight;
		const ctx = canvas.getContext("2d");

		if (ctx) {
			ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
			canvas.toBlob(
				(blob) => {
					if (request !== cameraRequest.current) return;
					if (blob) {
						const file = new File([blob], "capture.jpg", { type: "image/jpeg" });
						setReferenceFile(file);
						stopCamera();
					} else Toast.error("拍照失败，请重试");
				},
				"image/jpeg",
				0.9,
			);
		}
	};

	const selectPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
		if (e.target.files && e.target.files[0]) {
			setCropReady(false);
			setReferenceFile(e.target.files[0]);
			e.target.value = "";
		}
	};

	const openFullScreen = (photo: Photo, list: Photo[]) => {
		setFullScreenPhoto(photo);
		setFullScreenList(list);
	};

	const searchFromPhoto = (target: GarmentSeed) => {
		stopCamera();
		setFullScreenPhoto(null);
		setFullScreenList([]);
		setReferenceFile(null);
		setCropReady(false);
		setMode("upper");
		setMatchedPhotos([]);
		setIsGuestSelecting(false);
		setGuestSelectedIds([]);
		setSeed({...target, match_threshold: matchThreshold});
		document.getElementById("tab-upper")?.scrollIntoView({block: "nearest"});
	};

	const navigateFullScreen = (direction: "prev" | "next") => {
		if (!fullScreenPhoto) return;
		const idx = fullScreenList.findIndex((p) => p.id === fullScreenPhoto.id);
		const newIdx = direction === "prev" ? idx - 1 : idx + 1;
		if (newIdx >= 0 && newIdx < fullScreenList.length) {
			setFullScreenPhoto(fullScreenList[newIdx]);
		}
	};

	const handleDownloadSingle = async (photo: Photo) => {
		try {
			await downloadImage(photo.viewUrl, `${brandName}-${photo.id}.jpg`);
		} catch (error) {
			console.error("Single photo download failed:", error);
			Toast.error("照片下载失败。");
		}
	};

	const toggleGuestSelect = (photoId: string) => {
		setGuestSelectedIds((prev) =>
			prev.includes(photoId)
				? prev.filter((id) => id !== photoId)
				: [...prev, photoId],
		);
	};

	const handleGuestDownloadZip = async (photoList: Photo[]) => {
		const toDownload = photoList.filter((p) => guestSelectedIds.includes(p.id));
		if (toDownload.length === 0) return;

		setIsDownloadingZip(true);
		try {
			const zip = new JSZip();
			const fetchPromises = toDownload.map(async (photo, index) => {
				const blob = await fetchImageAsBlob(photo.viewUrl);
				const ext = blob.type.includes("png") ? "png" : "jpg";
				zip.file(`${brandName}-${index + 1}.${ext}`, blob);
			});
			await Promise.all(fetchPromises);

			const zipBlob = await zip.generateAsync({ type: "blob" });
			const url = URL.createObjectURL(zipBlob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `${brandName}-照片.zip`;
			document.body.appendChild(link);
			link.click();
			document.body.removeChild(link);
			URL.revokeObjectURL(url);
		} catch (error) {
			console.error("Zip download failed:", error);
			Toast.error("照片下载失败。");
		} finally {
			setIsDownloadingZip(false);
		}
	};

	async function searchBib(more = false) {
		const number = more ? bibResult?.number : bibInput.trim();
		if (!number || !/^(?=.*[0-9])[A-Za-z0-9]{1,24}$/.test(number)) {
			Toast.error("请输入参赛号码或其数字部分，保留前导零");
			return;
		}
		if (isSearching || (isTurnstileEnabled && !turnstileToken)) return;
		setIsSearching(true);
		if (!more) {
			setMatchedPhotos([]);
			setBibResult(null);
			setIsGuestSelecting(false);
			setGuestSelectedIds([]);
		}
		try {
			const response = await fetch(`/api/albums/${albumId}/guest/bib/search`, {
				method: "POST", headers: {"Content-Type":"application/json", "X-Turnstile-Token":turnstileToken ?? ""},
				body: JSON.stringify({number,after:more ? bibResult?.next : undefined}),
			});
			if (response.status === 404) {
				setBibEnabled(false);
				setMatchedPhotos([]);
				setMode("face");
				Toast.error("相册已关闭号码牌找图");
				return;
			}
			if (!response.ok) throw Error();
			const page = await response.json();
			const items = page.items.map((item: Photo) => ({...item, processed:true, isPublic:true}));
			appending.current = more;
			setMatchedPhotos(prev => more ? [...prev,...items] : items);
			setBibResult({number:number.toUpperCase(),next:page.next});
			if (!more && !items.length) Toast("未找到这个号码的公开照片");
		} catch {
			Toast.error("号码牌搜索失败，请重试");
		} finally {
			setIsSearching(false);
			if (isTurnstileEnabled) resetTurnstile();
		}
	}

	const resetTurnstile = () => {
		setTurnstileToken(null);
		setTurnstileWidgetKey((prev) => prev + 1);
	};

	const handleSearch = async () => {
		if (!referenceFile || !cropRef.current) return;
		if (isTurnstileEnabled && !turnstileToken) {
			Toast.error("请先完成人机验证。");
			return;
		}

		setIsGuestSelecting(false);
		setGuestSelectedIds([]);
		setIsSearching(true);
		setMatchedPhotos([]);


		try {
			const formData = new FormData();
			formData.append("file", await cropRef.current.exportImage());
			formData.append("match_threshold", matchThreshold.toFixed(2));
			if (!face) {
				const response = await fetch(`/api/albums/${albumId}/guest/upper/reference`, {
					method: "POST", body: formData, headers: turnstileToken ? { "X-Turnstile-Token": turnstileToken } : {},
				});
				if (!response.ok) throw new Error(await readErrorMessage(response, "服饰搜索失败，请重试"));
				if (response.status === 204) Toast("框内未识别到上装，请调整范围");
				else showGarmentMatches(await response.json());
				return;
			}
			formData.append("album_id", albumId);
			const headers: Record<string, string> = {};
			if (turnstileToken) {
				headers["X-Turnstile-Token"] = turnstileToken;
			}

			const aiRes = await fetch("/api/ai/search", {
				method: "POST",
				headers,
				body: formData,
			});


			if (!aiRes.ok) {
				const msg = await readErrorMessage(
					aiRes,
					"照片搜索服务暂时不可用，请稍后再试。",
				);
				throw new Error(msg);
			}

			let aiData: { matched_photo_ids?: string[] };
			try {
				aiData = await aiRes.json();
			} catch {
				throw new Error(
					"搜索结果读取失败，请重试。",
				);
			}
			const photoIds = aiData.matched_photo_ids;

			if (!photoIds || photoIds.length === 0) {
				Toast("这本相册中没有找到匹配的照片。");
				setIsSearching(false);
				return;
			}

			const sbRes = await fetch(`/api/albums/${albumId}/guest/search-results`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(photoIds),
			});

			if (!sbRes.ok) {
				const msg = await readErrorMessage(
					sbRes,
					"无法获取匹配照片。",
				);
				throw new Error(msg);
			}

			const finalPhotos = await sbRes.json();
			setMatchedPhotos(finalPhotos);
		} catch (err: unknown) {
			console.error(err);
			Toast.error(
				err instanceof TypeError ? "无法连接照片搜索服务，请重试。"
					: err instanceof Error ? err.message : "搜索失败，请重试。",
			);
		} finally {
			if (isTurnstileEnabled) resetTurnstile();
			setIsSearching(false);
		}
	};

	if (isLoading) {
		return (
			<div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950">
				<Loader2 className="w-10 h-10 animate-spin text-violet-600" />
			</div>
		);
	}

	if (loadFailed) {
		return (
			<div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 p-6 text-center">
				<Button onClick={() => window.location.reload()}>重试</Button>
			</div>
		);
	}

	return (
		<div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col lg:flex-row">
			<aside className="w-full lg:w-[26rem] shrink-0 bg-white dark:bg-zinc-900 px-5 py-6 sm:p-8 lg:sticky lg:top-16 lg:self-start lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto">
				<div className="mx-auto max-w-md space-y-6">
					<div role="tablist" aria-label="搜索方式"
						onKeyDown={event => {
							if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
							event.preventDefault();
							const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
							const current = Array.from(tabs).findIndex(tab => tab.getAttribute("aria-selected") === "true");
							const index = event.key === "Home" ? 0 : event.key === "End" ? tabs.length-1 :
								(current + (event.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length;
							tabs[index]?.focus();
							tabs[index]?.click();
						}} className="grid grid-flow-col auto-cols-fr gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
						{(["face", "upper", "bib"] as const).map(value => {
							if (value === "bib" && !bibEnabled) return null;
							const Icon = value === "face" ? ScanFace : value === "bib" ? Hash : Shirt;
							return <button key={value} role="tab" id={`tab-${value}`} aria-controls="search-panel" tabIndex={mode === value ? 0 : -1} aria-selected={mode === value} disabled={isSearching}
								className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium ${mode === value ? "bg-white text-violet-700 dark:bg-zinc-700 dark:text-violet-200" : "text-zinc-500"}`}
								onClick={() => {
									if (mode === value) return;
									stopCamera(); setSeed(null); setBibResult(null); resetTurnstile(); setMode(value); setReferenceFile(null); setCropReady(false); setMatchedPhotos([]);
									setIsGuestSelecting(false); setGuestSelectedIds([]);
								}}><Icon size={18} className={bibEnabled ? "hidden sm:block" : ""}/>{value === "face" ? "人脸识别" : value === "bib" ? "号码牌" : "服饰识别"}</button>;
						})}
					</div>
					<section role="tabpanel" id="search-panel" aria-labelledby={`tab-${mode}`} className="space-y-5">
					<header>
						<p className="mb-2 truncate text-sm text-zinc-500">{albumTitle}</p>
						<h1 className="text-2xl font-semibold tracking-tight">{mode === "bib" ? "用号码牌找照片" : referenceFile ? "调整搜索范围" : face ? "用人脸找照片" : "用上装找照片"}</h1>
						<p className="mt-2 text-sm leading-6 text-zinc-500">{mode === "bib" ? "可输入 C1776 或 1776，保留开头的 0。只搜索公开照片。" : referenceFile ? `拖动图片，双指或滑杆缩放，让${face ? "一张清晰的正脸" : "一件完整的上装"}落在框内。` : seed ? "当前参考来自相册中选定的上装。" : face ? "拍摄或选择一张清晰的正脸照，在相册中找到自己。" : upperEnabled ? "拍摄或选择一张上装照片，查找穿着相似的照片。" : "此相册暂未开启服饰识别。"}</p>
					</header>
					{mode === "bib" && bibEnabled && <form className="space-y-4" onSubmit={e=>{e.preventDefault(); void searchBib();}}>
						<input aria-label="参赛号码" autoComplete="off" autoCapitalize="characters" placeholder="例如 C1776 或 1776" value={bibInput}
							onChange={e=>setBibInput(e.target.value)} disabled={isSearching}
							className="w-full rounded-xl border border-zinc-300 bg-transparent px-4 py-3 text-lg uppercase tracking-wide focus:outline-2 focus:outline-violet-500 dark:border-zinc-700"/>
						{isTurnstileEnabled && <Turnstile key={turnstileWidgetKey} siteKey={turnstileSiteKey!}
							onSuccess={setTurnstileToken} onExpire={()=>setTurnstileToken(null)}
							onError={()=>{setTurnstileToken(null);Toast.error("人机验证失败");}}/>}
						<Button className="w-full bg-violet-600 py-6 text-base text-white hover:bg-violet-700" disabled={isSearching || (isTurnstileEnabled && !turnstileToken)}>
							{isSearching ? "正在查找…" : "查找照片"}
						</Button>
					</form>}
					{(face || (mode==="upper" && upperEnabled)) && <div className="space-y-5">
						{seed ? <>
							<AlbumGarmentSearch key={seed.photo + seed.garment + (seed.ticket ?? "") + seed.match_threshold} album={albumId} seed={seed} onMatches={showGarmentMatches}/>
							<Button variant="outline" onClick={() => setSeed(null)}>更换参考照片</Button>
						</> : isCameraOpen && !referenceFile ? (
							<div className="space-y-4">
								<div className="relative w-full aspect-square rounded-2xl overflow-hidden border-2 border-violet-300 dark:border-violet-700 shadow-lg bg-black">
									<video
										ref={videoRef}
										autoPlay
										playsInline
										muted
										className={`w-full h-full object-contain ${face ? "scale-x-[-1]" : ""}`}
									/>
								</div>
								<div className="flex gap-3 justify-center">
									<Button
										onClick={stopCamera}
										variant="outline"
										className="flex-1"
									>
										取消
									</Button>
									<Button
										onClick={takeDesktopPhoto}
										className="flex-1 bg-violet-600 hover:bg-violet-700"
									>
										拍照
									</Button>
								</div>
							</div>
						) : referenceFile ? (
							<div className="space-y-4">
								<SearchCrop file={referenceFile} face={face} cropRef={cropRef} onReady={setCropReady}/>
								<Button
									variant="ghost"
									size="sm"
									disabled={isSearching} onClick={() => { setReferenceFile(null); setCropReady(false); }}
									className="text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
								>
									更换照片
								</Button>
							</div>
						) : (
							<div className="space-y-3">
								<input hidden ref={captureRef} type="file" accept="image/*" aria-label="拍照" capture={face ? "user" : "environment"} onChange={selectPhoto} />
								<div className={(allowPhotoUpload || !face) ? "grid grid-cols-2 gap-3" : "grid"}>
									<button type="button" className={photoActionClass} onClick={() => /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ? captureRef.current?.click() : startDesktopCamera()}>
										<Video aria-hidden className="size-6 text-violet-600 dark:text-violet-400" />
										{face ? "拍摄自拍" : "拍摄上装"}
									</button>
									{(allowPhotoUpload || !face) && (
										<>
											<input aria-label="选择参考照片" hidden ref={uploadRef} type="file" accept="image/*" onChange={selectPhoto} />
											<button type="button" className={photoActionClass} onClick={() => uploadRef.current?.click()}>
												<Upload aria-hidden className="size-6 text-violet-600 dark:text-violet-400" />
												上传照片
											</button>
										</>
									)}
								</div>

							</div>
						)}

						{(referenceFile || seed) && <details className="space-y-2"><summary className="cursor-pointer text-sm text-zinc-500">调整匹配灵敏度</summary>
							<div className="flex items-center justify-between text-sm">
								<label htmlFor="match-threshold" className="font-medium">匹配阈值</label>
								<output htmlFor="match-threshold" className="tabular-nums">{matchThreshold.toFixed(2)}</output>
							</div>
							<input
								id="match-threshold"
								type="range"
								min="0.35"
								max="0.65"
								step="0.01"
								value={matchThreshold}
								disabled={isSearching}
								onChange={(event) => setMatchThreshold(event.target.valueAsNumber)}
								className="w-full accent-violet-600"
							/>
							<div className="flex justify-between text-xs text-zinc-500">
								<span>更严格</span>
								<span>更多结果</span>
							</div>
						</details>}

						{seed && seed.match_threshold !== matchThreshold && (
							<Button className="w-full bg-violet-600 py-6 text-base font-bold text-white hover:bg-violet-700"
								onClick={() => searchFromPhoto(seed)}>重新搜索</Button>
						)}

						{referenceFile && isTurnstileEnabled && (
							<div className="flex justify-center my-4">
								<Turnstile
									options={{ language: "zh-cn" }}
									key={turnstileWidgetKey}
									siteKey={turnstileSiteKey!}
									onSuccess={(token) => setTurnstileToken(token)}
									onExpire={() => setTurnstileToken(null)}
									onError={() => {setTurnstileToken(null); Toast.error("人机验证失败");}}
								/>
							</div>
						)}

						{referenceFile && <Button
							onClick={handleSearch}
							disabled={!cropReady || isSearching || (isTurnstileEnabled && !turnstileToken)}
							className="w-full bg-violet-600 hover:bg-violet-700 text-white py-6 text-base font-bold shadow-lg transition-all"
						>
							{isSearching ? (
								<>
									<Loader2 className="w-5 h-5 mr-2 animate-spin" /> 正在搜索相册…
								</>
							) : (
								"搜索相册"
							)}
						</Button>}
					</div>}
					</section>
				</div>
			</aside>

			<div className="flex-1 px-6 py-6 lg:px-12 lg:py-7 overflow-y-auto bg-zinc-50 dark:bg-zinc-950">
				<div className="max-w-6xl mx-auto space-y-12">
					{matchedPhotos.length > 0 && (
						<div ref={resultsRef} className="scroll-mt-20 space-y-6 animate-in slide-in-from-bottom-4 duration-500">
							<div className="flex items-center gap-3 border-b border-violet-100 dark:border-violet-900 pb-4">
								<UserSearch className="w-6 h-6 text-violet-500" />
								<h2 className="min-w-0 break-all text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
									{mode === "bib" ? bibResult?.number : face ? "我的照片" : "上装相似的照片"}
								</h2>
								<span className="bg-violet-100 dark:bg-violet-900 text-violet-600 dark:text-violet-400 text-sm font-bold px-4 py-1.5 rounded-full shadow-sm ml-auto">
									{matchedPhotos.length} 张匹配照片
								</span>
							</div>

							<div className="flex flex-wrap items-center gap-2">
								<Button
									variant={isGuestSelecting ? "secondary" : "outline"}
									size="sm"
									onClick={() => {
										setIsGuestSelecting(!isGuestSelecting);
										setGuestSelectedIds([]);
									}}
								>
									<CheckSquare className="w-4 h-4 mr-1.5" />
									{isGuestSelecting ? "取消" : "选择"}
								</Button>
								{isGuestSelecting && (
									<>
										<Button
											variant="outline"
											size="sm"
											onClick={() => {
												if (guestSelectedIds.length === matchedPhotos.length) {
													setGuestSelectedIds([]);
												} else {
													setGuestSelectedIds(matchedPhotos.map((p) => p.id));
												}
											}}
										>
											{guestSelectedIds.length === matchedPhotos.length
												? "取消全选"
												: "全选"}
										</Button>
										<span className="text-sm text-zinc-500 font-medium">
											{guestSelectedIds.length} 张已选
										</span>
										<Button
											size="sm"
											disabled={
												guestSelectedIds.length === 0 || isDownloadingZip
											}
											onClick={() => handleGuestDownloadZip(matchedPhotos)}
											className="bg-violet-600 hover:bg-violet-700 text-white"
										>
											{isDownloadingZip ? (
												<Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
											) : (
												<Download className="w-4 h-4 mr-1.5" />
											)}
											打包下载
										</Button>
									</>
								)}
							</div>

							<div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
								{matchedPhotos.map((photo) => (
									<div
										key={photo.id}
										className={`group relative aspect-[4/5] bg-zinc-200 dark:bg-zinc-800 rounded-xl overflow-hidden shadow-sm hover:shadow-lg cursor-pointer transition-all duration-300
									${isGuestSelecting && guestSelectedIds.includes(photo.id) ? "ring-4 ring-violet-500 scale-[0.98]" : "border-2 border-violet-400 dark:border-violet-600"}`}
										onClick={() => {
											if (isGuestSelecting) {
												toggleGuestSelect(photo.id);
											} else {
												openFullScreen(photo, matchedPhotos);
											}
										}}
									>
										<img
											src={photo.previewUrl || photo.viewUrl}
											alt="匹配的照片"
											className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
										/>

										{isGuestSelecting && (
											<div className="absolute top-3 right-3 z-10">
												<div
													className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shadow-md
													${guestSelectedIds.includes(photo.id) ? "bg-violet-600 border-violet-600" : "bg-black/30 border-white/80"}`}
												>
													{guestSelectedIds.includes(photo.id) && (
														<Check className="w-4 h-4 text-white" />
													)}
												</div>
											</div>
										)}

										{!isGuestSelecting && (
											<div className="pointer-events-none [&_button]:pointer-events-auto absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors duration-300 flex items-end justify-center pb-4 opacity-0 group-hover:opacity-100">
												<div className="flex gap-2">
													<button
														onClick={(e) => {
															e.stopPropagation();
															openFullScreen(photo, matchedPhotos);
														}}
														className="p-2 bg-white/90 hover:bg-white rounded-full shadow-lg transition-colors"
														title="全屏查看"
													>
														<Maximize2 className="w-4 h-4 text-zinc-800" />
													</button>
													<button
														onClick={(e) => {
															e.stopPropagation();
															handleDownloadSingle(photo);
														}}
														className="p-2 bg-white/90 hover:bg-white rounded-full shadow-lg transition-colors"
														title="下载"
													>
														<Download className="w-4 h-4 text-zinc-800" />
													</button>
												</div>
											</div>
										)}
									</div>
								))}
							</div>
							{mode === "bib" && bibResult?.next && <Button variant="outline" disabled={isSearching || (isTurnstileEnabled && !turnstileToken)} onClick={()=>searchBib(true)}>加载更多</Button>}
						</div>
					)}

					<div className="space-y-6">
						<div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-7">
							<div className="flex items-center gap-3">
								<Images className="w-6 h-6 text-zinc-400" />
								<h2 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
									公开照片
								</h2>
							</div>
							<span className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 text-sm font-bold px-4 py-1.5 rounded-full shadow-sm">
								{publicPhotos.length}{" "}
								张照片
							</span>
						</div>

						{publicPhotos.length === 0 ? (
							<div className="text-center py-20 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 border-dashed">
								<ImageIcon className="w-12 h-12 text-zinc-300 dark:text-zinc-600 mx-auto mb-4" />
								<h3 className="text-lg font-bold text-zinc-700 dark:text-zinc-300 mb-1">
									暂无公开照片
								</h3>
								<p className="text-zinc-500 text-sm max-w-xs mx-auto">
									相册主人还没有公开照片。你可以通过自拍查找有你的受保护照片。
								</p>
							</div>
						) : (
							<div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
								{publicPhotos.map((photo) => (
									<div
										key={photo.id}
										className="group relative aspect-[4/5] bg-zinc-200 dark:bg-zinc-800 rounded-xl overflow-hidden shadow-sm hover:shadow-lg border border-zinc-200 dark:border-zinc-700 cursor-pointer transition-all duration-300"
										onClick={() => openFullScreen(photo, publicPhotos)}
									>
										<img
											src={photo.viewUrl}
											alt="公开照片"
											className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
										/>
										<div className="pointer-events-none [&_button]:pointer-events-auto absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors duration-300 flex items-end justify-center pb-4 opacity-0 group-hover:opacity-100">
											<div className="flex gap-2">
												<button
													onClick={(e) => {
														e.stopPropagation();
														openFullScreen(photo, publicPhotos);
													}}
													className="p-2 bg-white/90 hover:bg-white rounded-full shadow-lg transition-colors"
													title="全屏查看"
												>
													<Maximize2 className="w-4 h-4 text-zinc-800" />
												</button>
												<button
													onClick={(e) => {
														e.stopPropagation();
														handleDownloadSingle(photo);
													}}
													className="p-2 bg-white/90 hover:bg-white rounded-full shadow-lg transition-colors"
													title="下载"
												>
													<Download className="w-4 h-4 text-zinc-800" />
												</button>
											</div>
										</div>
									</div>
								))}
							</div>
						)}
					</div>
				</div>
			</div>

			{fullScreenPhoto && (
				<div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center backdrop-blur-sm animate-in fade-in duration-200">
					{picker.available && (fullScreenPhoto.isPublic || fullScreenPhoto.ticket) && <div className="absolute top-5 left-5 z-20">
						{picker.regions ? <span className="rounded bg-black/70 px-3 py-2 text-sm text-white">点选要搜索的上装</span> :
							<Button variant="outline" disabled={isSearching || picker.busy} onClick={() => picker.choose(searchFromPhoto)}>找相似上装</Button>}
					</div>}
					<button
						onClick={() => setFullScreenPhoto(null)}
						className="absolute top-5 right-5 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors z-10"
					>
						<X className="w-6 h-6" />
					</button>

					<button
						onClick={() => handleDownloadSingle(fullScreenPhoto)}
						className="absolute top-5 right-20 p-3 bg-white/10 hover:bg-violet-600 rounded-full text-white transition-colors z-10"
						title="下载这张照片"
					>
						<Download className="w-5 h-5" />
					</button>

					{fullScreenList.findIndex((p) => p.id === fullScreenPhoto.id) > 0 && (
						<button
							onClick={() => navigateFullScreen("prev")}
							className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors z-10"
						>
							<ChevronLeft className="w-6 h-6" />
						</button>
					)}

					{fullScreenList.findIndex((p) => p.id === fullScreenPhoto.id) <
						fullScreenList.length - 1 && (
						<button
							onClick={() => navigateFullScreen("next")}
							className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors z-10"
						>
							<ChevronRight className="w-6 h-6" />
						</button>
					)}

					<div className="relative max-w-6xl w-full h-[85vh] flex items-center justify-center p-4">
						<div className="relative w-fit max-w-full"><img
							src={fullScreenPhoto.viewUrl}
							alt="全屏查看"
							className="max-w-full max-h-[80vh] block object-contain rounded-sm shadow-2xl"
						/>
							<GarmentChoices regions={picker.regions} onSelect={garment => searchFromPhoto({photo: fullScreenPhoto.id, garment, ticket: fullScreenPhoto.ticket})}/>
						</div>
					</div>

					<div className="absolute bottom-5 inset-x-4 text-center text-white text-sm font-medium">
						<span className="mr-3 break-all">作者：{fullScreenPhoto.photographerName || "未署名"}</span>
						{fullScreenList.findIndex((p) => p.id === fullScreenPhoto.id) + 1} /{" "}
						{fullScreenList.length}
					</div>
				</div>
			)}
		</div>
	);
}
