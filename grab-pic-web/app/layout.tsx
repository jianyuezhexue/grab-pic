import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import Navbar from "@/components/Navbar";

const geistSans = Geist({
	variable: "--font-geist-sans",
	subsets: ["latin"],
});

const geistMono = Geist_Mono({
	variable: "--font-geist-mono",
	subsets: ["latin"],
});

const SITE_URL = "https://grabpic.buildingblock.top";

export const metadata: Metadata = {
	metadataBase: new URL(SITE_URL),
	title: {
		default: "GrabPic · 活动相册与人脸搜图",
		template: "%s | GrabPic",
	},
	description:
		"上传活动照片，分享相册链接。访客通过自拍即可找到自己的照片。照片默认受保护，也可设为公开。",
	keywords: [
		"活动照片",
		"照片分享",
		"婚礼相册",
		"查找我的照片",
		"自拍搜图",
		"人脸识别",
		"活动摄影",
		"GrabPic",
	],
	openGraph: {
		title: "GrabPic · 活动相册与人脸搜图",
		description:
			"分享活动相册链接，让每位访客通过自拍找到自己的照片。",
		type: "website",
		siteName: "GrabPic",
		url: SITE_URL,
		locale: "zh_CN",
	},
	twitter: {
		card: "summary_large_image",
		title: "GrabPic · 活动相册与人脸搜图",
		description:
			"分享活动相册链接，让每位访客通过自拍找到自己的照片。",
		creator: "@grabpic",
	},
	robots: {
		index: true,
		follow: true,
		googleBot: {
			index: true,
			follow: true,
			"max-video-preview": -1,
			"max-image-preview": "large",
			"max-snippet": -1,
		},
	},
	alternates: {
		canonical: SITE_URL,
	},
	category: "technology",
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="zh-CN" suppressHydrationWarning>
			<head>
				<script
					dangerouslySetInnerHTML={{
						__html: `(function(){try{var t=localStorage.getItem('theme');if(t==='dark'){document.documentElement.classList.add('dark')}}catch(e){}})()`,
					}}
				/>
				<script
					type="application/ld+json"
					dangerouslySetInnerHTML={{
						__html: JSON.stringify({
							"@context": "https://schema.org",
							"@type": "WebApplication",
							name: "GrabPic",
							url: "https://grabpic.buildingblock.top",
							description:
								"使用人脸搜索分享活动照片。上传照片并分享链接，访客凭自拍即可找到自己的照片。照片可随时切换公开或受保护状态。",
							applicationCategory: "PhotographyApplication",
							operatingSystem: "Web",
							offers: {
								"@type": "Offer",
								price: "0",
								priceCurrency: "USD",
							},
							featureList: [
								"人脸匹配",
								"自拍搜图",
								"照片打包下载",
								"公开与受保护照片",
								"切换为受保护后自动安排扫描",
								"浏览器自拍",
								"二维码分享相册",
								"访客免注册",
							],
						}),
					}}
				/>
			</head>
			<body
				suppressHydrationWarning
				className={`${geistSans.variable} ${geistMono.variable} antialiased`}
			>
				<Navbar />
				{children}
				<Analytics />
			</body>
		</html>
	);
}
