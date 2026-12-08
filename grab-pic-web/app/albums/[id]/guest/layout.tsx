import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "查找我的照片",
	description:
		"拍一张自拍，在相册中找到有你的照片，还可以打包下载。",
	openGraph: {
		title: "查找我的照片 · GrabPic",
		description:
			"通过自拍找到活动中有你的照片。",
	},
	twitter: {
		card: "summary_large_image",
		title: "查找我的照片 · GrabPic",
		description:
			"通过自拍找到活动中有你的照片。",
	},
};

export default function GuestLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return children;
}
