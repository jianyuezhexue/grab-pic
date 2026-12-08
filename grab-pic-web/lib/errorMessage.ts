const messages: Record<string, string> = {
	"No face detected in selfie. Please try again.": "未检测到人脸，请换一张清晰的正脸照。",
	"Invalid album.": "相册地址无效。",
	"Bot check failed.": "人机验证失败，请重试。",
	"Bot activity detected.": "请重新完成人机验证。",
	"Empty file.": "所选文件为空，请重新选择。",
	"File too large. Maximum selfie size is 5 MB.": "自拍不能超过 5 MB，请选择较小的照片。",
	"Image dimensions are too large. Please upload a smaller photo.": "图片分辨率过高，请选择较小的照片。",
	"Invalid file type. Please upload a JPEG, PNG, or WebP image.": "请选择 JPEG、PNG 或 WebP 格式的照片。",
	"File is not a valid image. Please upload a real JPEG, PNG, or WebP photo.": "文件不是有效图片，请重新选择照片。",
	"Could not read image. Please upload a valid JPEG, PNG, or WebP photo.": "无法读取图片，请选择有效的照片。",
	"Face analysis timed out. Please try a clearer photo.": "人脸识别超时，请换一张清晰的照片。",
	"Each photo must be between 1 byte and 10 MB.": "请选择非空且不超过 10 MB 的照片。",
	"You do not have permission to upload to this album.": "你没有向此相册上传照片的权限。",
};

export async function readErrorMessage(response: Response, fallback: string) {
	if (response.status === 429) return "操作过于频繁，请稍后重试。";
	if (response.status === 401) return "登录已过期，请重新登录。";
	const raw = await response.text();
	let detail = raw;
	try {
		detail = JSON.parse(raw)?.error ?? "";
	} catch {
		// 部分相册接口直接返回纯文本。
	}
	if (typeof detail !== "string") return fallback;
	const limit = detail.match(/^You have reached the maximum of (\d+) photos/);
	if (limit) return `已达到 ${limit[1]} 张照片的上限，请清理旧照片后再上传。`;
	const batch = detail.match(/^Upload count must be between 1 and (\d+)/);
	if (batch) return `每次可上传 1 至 ${batch[1]} 张照片。`;
	return messages[detail] ?? fallback;
}
