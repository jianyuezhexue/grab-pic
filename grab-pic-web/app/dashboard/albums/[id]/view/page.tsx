"use client";
import { brandName } from "@/lib/brand";
import styles from "./badges.module.css";
import { useGarmentPicker } from "@/components/AlbumGarmentSearch";
import { BibSettings, useBibEditor, type BibCounts } from "@/components/BibSettings";
import { UpperSettings, type PhotoScans } from "@/components/UpperSearch";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import Toast from "tdesign-mobile-react/es/toast";
import "tdesign-mobile-react/es/toast/style/index.css";
import { Button } from "@/components/ui/button";
import {
	Lock,
	Globe,
	Share2,
	UploadCloud,
	Loader2,
	X,
	UserSearch,
	Eye,
	EyeOff,
	Shirt,
	Hash,
	Download,
	Trash2,
	CheckSquare,
	Check,
	Copy,
	SquareCheckBig,
	ArrowLeft,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch } from "@/lib/api";
import { useRequireAuth } from "@/lib/useRequireAuth";
import JSZip from "jszip";
import { fetchImageAsBlob, downloadImage } from "@/lib/download";

interface Photo {
	id: string;
	viewUrl: string;
	photographerName: string;
	isPublic: boolean;
	processed: boolean;
	faceCount: number;
	faceBoxes: string[];
}

function UpperScanBadge({ scan }: { scan?: PhotoScans[string] }) {
	if (!scan || scan.status === "failed") return null;
	const complete = scan.status === "done" || scan.status === "no_upper";
	const label = complete ? `上衣 ${scan.count} 件` : "上衣扫描中";
	return (
		<span title={label} aria-label={label} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-teal-500 bg-teal-700 px-2 py-1 text-[10px] font-bold text-white">
			<Shirt className="size-3" />
			<span className={styles.full}>{complete ? label : "扫描中"}</span>
			<span className={styles.compact}>{complete ? <><span className={styles.caption}>上衣 </span>{scan.count}</> : <><span className={styles.caption}>扫描中</span><span className={styles.dots}>…</span></>}</span>
		</span>
	);
}

export default function AlbumViewPage() {
	const { isLoading: isAuthLoading, isAuthenticated } = useRequireAuth();
	const params = useParams<{ id: string }>();
	const router = useRouter();
	const albumId = params?.id || "";

	const [photos, setPhotos] = useState<Photo[]>([]);
	const [scans, setScans] = useState<PhotoScans>({});
	const [author, setAuthor] = useState("");
	const [photographers, setPhotographers] = useState<{ photographerName: string; photoCount: number }[]>([]);
	const [revision, setRevision] = useState(0);
	const [isLoading, setIsLoading] = useState(true);

	const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
	const [bibCounts, setBibCounts] = useState<BibCounts | null>(null);
	const bibEnabled = bibCounts !== null;
	const bib = useBibEditor(albumId, bibEnabled ? selectedPhoto?.id : undefined);
	const picker = useGarmentPicker(albumId, selectedPhoto);
	const [imageDims, setImageDims] = useState({ width: 1, height: 1 });
	const [showBoxes, setShowBoxes] = useState(false);

	const [isSelectionMode, setIsSelectionMode] = useState(false);
	const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);

	const [isShareModalOpen, setIsShareModalOpen] = useState(false);
	const [isCopied, setIsCopied] = useState(false);
	const [isDownloadingZip, setIsDownloadingZip] = useState(false);

	useEffect(() => {
		if (!albumId || !isAuthenticated) return;
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout>;
		async function refresh() {
			try {
				const base = `/api/albums/${albumId}`;
				const query = author ? "?" + new URLSearchParams({ photographerName: author }) : "";
				const options = { signal: controller.signal };
				const [response, counts] = await Promise.all([
					apiFetch(`${base}/photos${query}`, options),
					apiFetch(`${base}/photographers`, options),
				]);
				if (!response.ok || !counts.ok) throw new Error();
				const [data, authors]: [Photo[], typeof photographers] = await Promise.all([response.json(), counts.json()]);
				if (controller.signal.aborted) return;
				setPhotos(data);
				setPhotographers(authors);
				if (data.some(photo => !photo.processed)) timer = setTimeout(refresh, 5000);
			} catch {
				if (!controller.signal.aborted) {
					Toast.error("照片加载失败，请重试。");
					timer = setTimeout(refresh, 15000);
				}
			} finally {
				if (!controller.signal.aborted) setIsLoading(false);
			}
		}
		void refresh();
		return () => { controller.abort(); clearTimeout(timer); };
	}, [albumId, isAuthenticated, author, revision]);

	const handleShareClick = () => {
		setIsShareModalOpen(true);
		setIsCopied(false);
	};

	const handleCopyLink = () => {
		const url = `${window.location.origin}/albums/${albumId}/guest`;
		navigator.clipboard.writeText(url);
		setIsCopied(true);
		setTimeout(() => setIsCopied(false), 2000);
	};

	const toggleSelection = (photoId: string) => {
		setSelectedPhotoIds((prev) =>
			prev.includes(photoId)
				? prev.filter((id) => id !== photoId)
				: [...prev, photoId],
		);
	};

	const handleDeleteSelected = async () => {
		if (selectedPhotoIds.length === 0) return;
		const count = selectedPhotoIds.length;
		const confirmDelete = window.confirm(
			`永久删除 ${count} 张照片？此操作无法撤销。`,
		);
		if (!confirmDelete) return;

		try {
			for (const id of selectedPhotoIds) {
				const response = await apiFetch(`/api/albums/${albumId}/photos/${id}`, { method: "DELETE" });
				if (!response.ok) throw new Error();
			}
			setPhotos((prev) => prev.filter((p) => !selectedPhotoIds.includes(p.id)));
			setSelectedPhotoIds([]);
			setIsSelectionMode(false);
		} catch (error) {
			console.error("Batch delete failed:", error);
			Toast.error("部分照片删除失败。");
		} finally {
			setRevision(value => value + 1);
		}
	};

	const handleSelectAll = () => {
		if (selectedPhotoIds.length === photos.length) {
			setSelectedPhotoIds([]);
		} else {
			setSelectedPhotoIds(photos.map((p) => p.id));
		}
	};

	const handleDownloadSelectedZip = async () => {
		const idsToDownload = selectedPhotoIds.length > 0 ? selectedPhotoIds : [];
		if (idsToDownload.length === 0) return;

		setIsDownloadingZip(true);
		try {
			const zip = new JSZip();
			const photosToDownload = photos.filter((p) =>
				idsToDownload.includes(p.id),
			);

			const fetchPromises = photosToDownload.map(async (photo, index) => {
				const blob = await fetchImageAsBlob(photo.viewUrl);
				const ext = blob.type.includes("png") ? "png" : "jpg";
				zip.file(`${brandName}-${index + 1}.${ext}`, blob);
			});

			await Promise.all(fetchPromises);

			const zipBlob = await zip.generateAsync({ type: "blob" });
			const url = URL.createObjectURL(zipBlob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `${brandName}-相册-${albumId}.zip`;
			document.body.appendChild(link);
			link.click();
			document.body.removeChild(link);
			URL.revokeObjectURL(url);
		} catch (error) {
			console.error("Zip download failed:", error);
			Toast.error("照片打包下载失败。");
		} finally {
			setIsDownloadingZip(false);
		}
	};

	const handleTogglePrivacySelected = async (makePublic: boolean) => {
		if (selectedPhotoIds.length === 0) return;

		const count = selectedPhotoIds.length;
		const message = makePublic
			? `将 ${count} 张照片 设为公开？持有相册链接的人都能查看。`
			: `将 ${count} 张照片 设为受保护？访客可通过自拍匹配查看，尚未扫描的照片将加入扫描队列。`;
		const confirmToggle = window.confirm(message);
		if (!confirmToggle) return;

		try {
			for (const id of selectedPhotoIds) {
				await apiFetch(
					`/api/albums/${albumId}/photos/${id}/privacy?makePublic=${makePublic}`,
					{ method: "PUT" },
				);
			}
			setPhotos((prev) =>
				prev.map((p) =>
					selectedPhotoIds.includes(p.id) ? { ...p, isPublic: makePublic } : p,
				),
			);
			setSelectedPhotoIds([]);
			setIsSelectionMode(false);
		} catch (error) {
			console.error("Batch privacy toggle failed:", error);
			Toast.error("更新照片可见范围失败。");
		}
	};

	const handleTogglePrivacySingle = async () => {
		if (!selectedPhoto) return;
		const newStatus = !selectedPhoto.isPublic;

		try {
			const res = await apiFetch(
				`/api/albums/${albumId}/photos/${selectedPhoto.id}/privacy?makePublic=${newStatus}`,
				{ method: "PUT" },
			);
			if (res.ok) {
				setPhotos((prev) =>
					prev.map((p) =>
						p.id === selectedPhoto.id ? { ...p, isPublic: newStatus } : p,
					),
				);
				setSelectedPhoto({ ...selectedPhoto, isPublic: newStatus });
			}
		} catch (error) {
			console.error("Privacy toggle failed:", error);
			Toast.error("更新照片可见范围失败。");
		}
	};

	const handleDeleteAlbum = async () => {
		const confirmDelete = window.confirm(
			"确定永久删除整个相册及其中的所有照片吗？此操作无法撤销。",
		);
		if (!confirmDelete) return;

		try {
			const res = await apiFetch(`/api/albums/${albumId}`, {
				method: "DELETE",
			});
			if (res.ok) {
				router.push("/dashboard");
			} else {
				Toast.error("相册删除失败。");
			}
		} catch (error) {
			console.error("Delete album failed:", error);
		}
	};

	const handleDownload = async () => {
		if (!selectedPhoto) return;
		try {
			await downloadImage(selectedPhoto.viewUrl, `${brandName}-${selectedPhoto.id}.jpg`);
		} catch (error) {
			console.error("Single photo download failed:", error);
			Toast.error("照片下载失败。");
		}
	};

	const handleDeleteSingle = async () => {
		if (!selectedPhoto) return;
		const confirmDelete = window.confirm(
			"确定永久删除这张照片吗？",
		);
		if (!confirmDelete) return;

		try {
			const res = await apiFetch(
				`/api/albums/${albumId}/photos/${selectedPhoto.id}`,
				{ method: "DELETE" },
			);
			if (res.ok) {
				setPhotos((prev) => prev.filter((p) => p.id !== selectedPhoto.id));
				setRevision(value => value + 1);
				setSelectedPhoto(null);
			} else {
				Toast.error("照片删除失败。");
			}
		} catch (error) {
			console.error("Delete failed:", error);
		}
	};

	if (isAuthLoading || !isAuthenticated || isLoading) {
		return (
			<div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950">
				<Loader2 className="w-10 h-10 animate-spin text-violet-600" />
			</div>
		);
	}

	return (
		<div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 p-6 lg:p-10">
			<div className="max-w-7xl mx-auto space-y-6">
				<button
					onClick={() => router.push("/dashboard")}
					className="flex items-center gap-1.5 text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors"
				>
					<ArrowLeft className="w-4 h-4" />
					返回我的相册
				</button>

				<div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden">
					<div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 p-6">
						<div>
							<h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
								相册照片
							</h1>
							<p className="text-zinc-500 mt-1">
								相册管理 · {photos.length}{" "}
								张照片
							</p>
							<div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
								<label className="flex items-center gap-2 text-sm">
									作者
									<select value={author} className="rounded-md border bg-background px-2 py-1"
										onChange={event => {
											setAuthor(event.target.value);
											setPhotos([]);
											setSelectedPhotoIds([]);
											setIsSelectionMode(false);
											setIsLoading(true);
										}}>
										<option value="">全部作者</option>
										{author && !photographers.some(p => p.photographerName === author) && (
											<option value={author}>{author} · 0 张</option>
										)}
										{photographers.map(p => (
											<option key={p.photographerName} value={p.photographerName}>
												{p.photographerName} · {p.photoCount} 张
											</option>
										))}
									</select>
								</label>
								<UpperSettings key={albumId} album={albumId} onScans={setScans} />
								<BibSettings key={"bib"+albumId} album={albumId} onCounts={setBibCounts} revision={bib.revision + revision}/>
							</div>
						</div>

						{!isSelectionMode && (
							<div className="flex gap-2 w-full sm:w-auto flex-wrap">
								<Button
									onClick={() => setIsSelectionMode(true)}
									variant="outline"
									disabled={photos.length === 0}
								>
									<CheckSquare className="w-4 h-4 mr-2" /> 选择
								</Button>
								<Button
									onClick={() => router.push(`/dashboard/albums/${albumId}`)}
									variant="outline"
								>
									<UploadCloud className="w-4 h-4 mr-2" /> 继续添加
								</Button>
								<Button
									onClick={handleShareClick}
									className="bg-violet-600 hover:bg-violet-700 text-white"
								>
									<Share2 className="w-4 h-4 mr-2" /> 分享
								</Button>
								<Button
									onClick={handleDeleteAlbum}
									variant="outline"
									className="border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 px-3"
									title="删除整个相册"
								>
									<Trash2 className="w-4 h-4" />
								</Button>
							</div>
						)}
					</div>

					{isSelectionMode && (
						<div className="border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800 px-6 py-4">
							<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
								<div className="flex items-center gap-3">
									<span className="text-sm font-bold text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900 px-3 py-1 rounded-full">
										{selectedPhotoIds.length} 张已选
									</span>
									<Button onClick={handleSelectAll} variant="outline" size="sm">
										<SquareCheckBig className="w-4 h-4 mr-2" />
										{selectedPhotoIds.length === photos.length
											? "取消全选"
											: "全选"}
									</Button>
								</div>

								<div className="flex items-center gap-2 flex-wrap">
									<Button
										onClick={handleDownloadSelectedZip}
										variant="outline"
										size="sm"
										disabled={selectedPhotoIds.length === 0 || isDownloadingZip}
									>
										{isDownloadingZip ? (
											<Loader2 className="w-4 h-4 mr-2 animate-spin" />
										) : (
											<Download className="w-4 h-4 mr-2" />
										)}
										{isDownloadingZip ? "正在打包…" : "下载"}
									</Button>
									<Button
										onClick={() => handleTogglePrivacySelected(true)}
										variant="outline"
										size="sm"
										disabled={selectedPhotoIds.length === 0}
										title="持有相册链接的人都能查看"
									>
										<Globe className="w-4 h-4 mr-2" /> 设为公开
									</Button>
									<Button
										onClick={() => handleTogglePrivacySelected(false)}
										variant="outline"
										size="sm"
										disabled={selectedPhotoIds.length === 0}
										title="人脸匹配后可查看"
									>
										<Lock className="w-4 h-4 mr-2" /> 设为受保护
									</Button>
									<Button
										onClick={handleDeleteSelected}
										variant="outline"
										size="sm"
										disabled={selectedPhotoIds.length === 0}
										className="border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300"
									>
										<Trash2 className="w-4 h-4 mr-2" /> 删除
									</Button>
								</div>

								<Button
									onClick={() => {
										setIsSelectionMode(false);
										setSelectedPhotoIds([]);
									}}
									variant="ghost"
									size="sm"
									className="text-zinc-500 hover:text-zinc-700 shrink-0"
								>
									<X className="w-4 h-4 mr-1.5" /> 完成
								</Button>
							</div>
						</div>
					)}
				</div>

				{photos.length === 0 ? (
					<div className="text-center py-20 text-zinc-500">
						{author ? "该作者在此相册中暂无照片。" : "相册里还没有照片，上传几张试试吧。"}
					</div>
				) : (
					<div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
						{photos.map((photo) => (
							<div
								key={photo.id}
								onClick={() => {
									if (isSelectionMode) {
										toggleSelection(photo.id);
									} else {
										setSelectedPhoto(photo);
										setShowBoxes(false);
									}
								}}
								className={`group relative aspect-square [container-type:inline-size] bg-zinc-100 dark:bg-zinc-800 rounded-xl overflow-hidden shadow-sm transition-all cursor-pointer
                                    ${selectedPhotoIds.includes(photo.id) ? "ring-4 ring-violet-500 scale-[0.98]" : "border border-zinc-200 dark:border-zinc-700 hover:border-violet-400"}`}
							>
								<Image
									src={photo.viewUrl}
									alt="相册照片"
									fill
									className="object-cover transition-transform duration-500 group-hover:scale-105"
									unoptimized
								/>

								{isSelectionMode && (
									<div className="absolute top-2 right-2 z-10">
										<div
											className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors shadow-md
                                            ${selectedPhotoIds.includes(photo.id) ? "bg-violet-600 border-violet-600" : "bg-black/30 border-white/80 hover:border-white"}`}
										>
											{selectedPhotoIds.includes(photo.id) && (
												<Check className="w-4 h-4 text-white" />
											)}
										</div>
									</div>
								)}

								<div className="absolute top-2 left-2">
									<span
										className={`flex items-center gap-1.5 py-1 px-2.5 rounded-full text-[10px] font-bold uppercase tracking-wider backdrop-blur-md shadow-sm border transition-colors duration-300
                                        ${
																					photo.isPublic
																						? "bg-emerald-500/90 text-white border-emerald-400"
																						: "bg-zinc-900/80 text-zinc-100 border-zinc-700"
																				}`}
									>
										{photo.isPublic ? (
											<Globe className="w-3 h-3" />
										) : (
											<Lock className="w-3 h-3" />
										)}
										{photo.isPublic ? "公开" : "受保护"}
									</span>
								</div>

								<div className={styles.badges}>
									{!photo.processed && !photo.isPublic ? (
										<span title="人脸扫描中" aria-label="人脸扫描中" className="flex items-center gap-1.5 py-1 px-2.5 rounded-full text-[10px] font-bold bg-amber-500/90 text-white backdrop-blur-md shadow-sm border border-amber-400">
											<Loader2 className="w-3 h-3 animate-spin" /><span className={styles.full}>正在扫描…</span><span className={styles.compact}><span className={styles.caption}>扫描中</span><span className={styles.dots}>…</span></span>
										</span>
									) : (
										photo.processed && (
											<button
												onClick={(e) => {
													e.stopPropagation();
													if (isSelectionMode) {
														toggleSelection(photo.id);
													} else {
														setSelectedPhoto(photo);
														setShowBoxes(true);
													}
												}}
												aria-label={`已扫描（${photo.faceCount || 0} 人）`}
												title={`已扫描（${photo.faceCount || 0} 人）`}
												className="flex items-center gap-1.5 py-1 px-3 rounded-full text-[10px] font-bold bg-violet-600 text-white hover:bg-violet-700 transition-colors shadow-lg border border-violet-400"
											>
												<UserSearch className="w-3 h-3" />
												<span className={styles.full}>已扫描（{photo.faceCount || 0} 人）</span>
												<span className={styles.compact}><span className={styles.caption}>人脸 </span>{photo.faceCount || 0}</span>
											</button>
										)
									)}
									<UpperScanBadge scan={scans[photo.id]} />
									{bibCounts?.[photo.id] !== undefined && (
										<span title={`参赛号（${bibCounts[photo.id]}）`} aria-label={`参赛号（${bibCounts[photo.id]}）`} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-300 px-2 py-1 text-[10px] font-bold text-zinc-950">
											<Hash className="size-3" aria-hidden="true" />
											<span className={styles.number}>参赛号（{bibCounts[photo.id]}）</span>
											<span className={styles.shortNumber}>{bibCounts[photo.id]}</span>
										</span>
									)}
								</div>
							</div>
						))}
					</div>
				)}
			</div>

			{isShareModalOpen && (
				<div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
					<div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-xl border border-zinc-200 dark:border-zinc-800 max-w-md w-full p-6 relative">
						<button
							onClick={() => setIsShareModalOpen(false)}
							className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
						>
							<X className="w-5 h-5" />
						</button>

						<div className="text-center space-y-4 mb-4 mt-2">
							<div className="w-12 h-12 bg-violet-100 dark:bg-violet-900 rounded-full flex items-center justify-center mx-auto">
								<Share2 className="w-6 h-6 text-violet-600 dark:text-violet-400" />
							</div>
							<h3 className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
								分享给访客
							</h3>
							<p className="text-zinc-500 text-sm">
								把链接发给访客，他们就能用自拍查找自己的照片。
							</p>
						</div>

						<div className="flex flex-col items-center gap-3 p-5 bg-white rounded-xl border border-zinc-200 dark:border-zinc-700">
							<QRCodeSVG
								value={`${window.location.origin}/albums/${albumId}/guest`}
								size={180}
								level="H"
								marginSize={2}
								fgColor="#7c3aed"
								bgColor="#ffffff"
							/>
							<p className="text-xs text-zinc-400">
								使用手机相机扫码打开
							</p>
						</div>

						<div className="flex items-center space-x-2 bg-zinc-100 dark:bg-zinc-800 p-2 rounded-xl border border-zinc-200 dark:border-zinc-700">
							<div className="flex-1 truncate text-sm text-zinc-600 dark:text-zinc-300 px-2 font-mono">
								{`${window.location.origin}/albums/${albumId}/guest`}
							</div>
							<Button
								onClick={handleCopyLink}
								size="sm"
								className={`shrink-0 transition-all ${isCopied ? "bg-emerald-600 hover:bg-emerald-700" : "bg-violet-600 hover:bg-violet-700"}`}
							>
								{isCopied ? (
									<Check className="w-4 h-4 mr-1.5" />
								) : (
									<Copy className="w-4 h-4 mr-1.5" />
								)}
								{isCopied ? "已复制" : "复制链接"}
							</Button>
						</div>
					</div>
				</div>
			)}

			{selectedPhoto && (
				<div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm animate-in fade-in duration-300">
					<div className="relative max-w-5xl w-full bg-zinc-900 rounded-2xl overflow-y-auto shadow-2xl border border-zinc-800 flex flex-col max-h-[90vh] [&>*]:shrink-0">
						<div className="flex flex-wrap justify-between items-center gap-3 p-4 sm:p-6 border-b border-zinc-800">
							<div>
								<h3 className="text-white font-bold text-lg">
									照片标记
								</h3>
								<p className="text-zinc-400 text-xs mt-0.5">
									作者：{selectedPhoto.photographerName || "未署名"} · {selectedPhoto.faceCount} 张人脸
								</p>
							</div>

							<div className="flex flex-wrap items-center gap-2">
								<Button
									onClick={handleTogglePrivacySingle}
									variant="secondary"
									size="sm"
									className={`text-white hover:text-white border-transparent 
                                        ${
																					selectedPhoto.isPublic
																						? "bg-emerald-600 hover:bg-emerald-700"
																						: "bg-amber-600 hover:bg-amber-700"
																				}`}
									title={
										selectedPhoto.isPublic
											? "当前为公开照片，持有链接的人都能查看。点击设为受保护。"
											: "当前为受保护照片，访客可通过自拍匹配查看。点击设为公开。"
									}
								>
									{selectedPhoto.isPublic ? (
										<>
											<Globe className="w-4 h-4 mr-2" /> 公开
										</>
									) : (
										<>
											<Lock className="w-4 h-4 mr-2" /> 受保护
										</>
									)}
								</Button>

								<div className="w-px h-6 bg-zinc-700 mx-1"></div>

								<Button
									onClick={() => setShowBoxes(!showBoxes)}
									variant="secondary"
									size="sm"
									className={`border-zinc-700 transition-colors ${showBoxes ? "bg-violet-950 text-violet-400 hover:bg-violet-900" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"}`}
									title={showBoxes ? "隐藏人脸框" : "显示人脸框"}
								>
									{showBoxes ? (
										<EyeOff className="w-4 h-4" />
									) : (
										<Eye className="w-4 h-4" />
									)}
									<span className="hidden sm:inline ml-2">
										{showBoxes ? "隐藏人脸框" : "显示人脸框"}
									</span>
								</Button>

								<Button
									onClick={() => picker.regions ? picker.hideRegions() : picker.choose()}
									disabled={!picker.available || picker.busy}
									aria-pressed={!!picker.regions}
									variant="secondary"
									size="sm"
									className={picker.regions ? "bg-teal-950 text-teal-300 hover:bg-teal-900" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"}
									title={picker.regions ? "隐藏上衣框" : "显示上衣框"}
								>
									<Shirt className="w-4 h-4" />
									<span className="hidden sm:inline ml-2">{picker.regions ? "隐藏上衣框" : "显示上衣框"}</span>
								</Button>

								<Button
									onClick={handleDownload}
									variant="secondary"
									size="sm"
									className="bg-zinc-800 text-zinc-300 hover:bg-violet-600 hover:text-white border-zinc-700 hover:border-violet-500"
									title="下载原图"
								>
									<Download className="w-4 h-4" />
								</Button>

								<Button
									onClick={handleDeleteSingle}
									variant="secondary"
									size="sm"
									className="bg-zinc-800 text-zinc-300 hover:bg-red-600 hover:text-white border-zinc-700 hover:border-red-500"
									title="删除照片"
								>
									<Trash2 className="w-4 h-4" />
								</Button>

								<div className="w-px h-6 bg-zinc-700 mx-1"></div>

								<button
									onClick={() => {
										setSelectedPhoto(null);
										setImageDims({ width: 1, height: 1 });
									}}
									className="p-2 bg-zinc-800 text-zinc-400 rounded-full hover:bg-zinc-700 hover:text-white transition-colors ml-1"
								>
									<X className="w-5 h-5" />
								</button>
							</div>
						</div>

						{bibEnabled && bib.panel}
						<div className="relative flex justify-center items-center bg-black p-4">
							<div className="relative inline-block max-w-full max-h-full">
								<img
									src={selectedPhoto.viewUrl}
									alt="照片详情"
									className="max-w-full max-h-[65vh] w-auto h-auto block shadow-2xl rounded-sm"
									onLoad={(e) => {
										setImageDims({
											width: e.currentTarget.naturalWidth,
											height: e.currentTarget.naturalHeight,
										});
									}}
								/>

								{picker.regions?.map(({id, box: [x, y, width, height]}) => (
									<div key={id} data-garment-box className="pointer-events-none absolute rounded border-2 border-teal-400 bg-teal-400/10"
										style={{left: x * 100 + "%", top: y * 100 + "%", width: width * 100 + "%", height: height * 100 + "%"}} />
								))}
								{bibEnabled && bib.boxes}
								{showBoxes &&
									selectedPhoto.faceBoxes?.map((boxStr, idx) => {
										const box = JSON.parse(boxStr);
										return (
											<div
												key={idx}
												className="absolute border-2 border-violet-400 bg-violet-500/10 rounded-lg shadow-[0_0_15px_rgba(139,92,246,0.4)] transition-all hover:bg-violet-500/30"
												style={{
													left: `${(box.x / imageDims.width) * 100}%`,
													top: `${(box.y / imageDims.height) * 100}%`,
													width: `${(box.w / imageDims.width) * 100}%`,
													height: `${(box.h / imageDims.height) * 100}%`,
												}}
											>
												<span className="absolute -top-6 left-0 bg-violet-600 text-white text-[9px] px-1.5 py-0.5 rounded font-bold uppercase whitespace-nowrap">
													编号： {idx + 1}
												</span>
											</div>
										);
									})}
							</div>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
