import { brandName, siteTitle, siteDescription } from "@/lib/brand";
import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import Navbar from "@/components/Navbar";

const SITE_URL = "https://grabpic.buildingblock.top";

export const metadata: Metadata = {
	metadataBase: new URL(SITE_URL),
	title: {
		default: siteTitle,
		template: `%s | ${brandName}`,
	},
	description: siteDescription,
	keywords: [
		"活动照片",
		"照片分享",
		"婚礼相册",
		"查找我的照片",
		"自拍搜图",
		"人脸识别",
		"活动摄影",
		"赛事活动",
		"衣服搜图",
		"号码布搜图",
		brandName,
	],
	openGraph: {
		title: siteTitle,
		description: siteDescription,
		type: "website",
		siteName: brandName,
		url: SITE_URL,
		locale: "zh_CN",
	},
	twitter: {
		card: "summary_large_image",
		title: siteTitle,
		description: siteDescription,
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
							name: brandName,
							url: "https://grabpic.buildingblock.top",
							description: siteDescription,
							applicationCategory: "PhotographyApplication",
							operatingSystem: "Web",
							offers: {
								"@type": "Offer",
								price: "0",
								priceCurrency: "USD",
							},
							featureList: [
								"上衣匹配",
								"号码布搜图",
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
				className={`${GeistSans.variable} ${GeistMono.variable} antialiased`}
			>
				<Navbar />
				{children}
				<Analytics />
			</body>
		</html>
	);
}
