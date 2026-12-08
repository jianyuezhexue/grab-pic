import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "GrabPic · 活动相册与人脸搜图",
		short_name: "GrabPic",
		description:
			"上传活动照片并分享链接，访客通过自拍即可找到自己的照片。",
		start_url: "/",
		display: "standalone",
		background_color: "#09090b",
		theme_color: "#7c3aed",
		icons: [
			{
				src: "/icon",
				sizes: "32x32",
				type: "image/png",
			},
			{
				src: "/apple-icon",
				sizes: "180x180",
				type: "image/png",
			},
		],
	};
}
