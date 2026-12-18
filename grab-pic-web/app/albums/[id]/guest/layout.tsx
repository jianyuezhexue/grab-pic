import { brandName } from "@/lib/brand";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "查找我的照片",
	description:
		"使用自拍找照片，或在已开启相关功能的相册中按衣服、号码布搜图，支持打包下载。",
	openGraph: {
		title: `查找我的照片 · ${brandName}`,
		description:
			"通过自拍或相册已开启的衣服、号码布搜图找到活动照片。",
	},
	twitter: {
		card: "summary_large_image",
		title: `查找我的照片 · ${brandName}`,
		description:
			"通过自拍或相册已开启的衣服、号码布搜图找到活动照片。",
	},
};

export default function GuestLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return children;
}
