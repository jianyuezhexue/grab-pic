"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { watchUser } from "@/lib/auth";
import {
	Shield,
	Share2,
	ScanFace,
	Download,
	Upload,
	Camera,
	Users,
	Lock,
	Globe,
	ArrowRight,
	CheckCircle2,
	LayoutDashboard,
	Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import GrabPicLogo from "@/components/GrabPicLogo";

export default function Home() {
	const router = useRouter();
	const [isLoggedIn, setIsLoggedIn] = useState(false);

	useEffect(() => watchUser(user => {
		setIsLoggedIn(!!user);
	}), []);

	return (
		<main className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col">
			<section aria-label="首页介绍" className="flex-1 flex flex-col items-center justify-center text-center px-6 pt-20 pb-16 space-y-10">
				<GrabPicLogo size="xl" showText={false} />

				<div className="space-y-5 max-w-2xl">
					<h1 className="text-5xl sm:text-6xl font-black tracking-tighter text-zinc-900 dark:text-zinc-50 leading-[1.05]">
						让每个人都能找到{" "}
						<span className="text-violet-600 dark:text-violet-400">
							自己的照片
						</span>
					</h1>
					<p className="text-lg sm:text-xl text-zinc-500 dark:text-zinc-400 leading-relaxed max-w-xl mx-auto">
						上传活动照片，把相册链接发给大家。访客拍一张自拍，就能找到有自己的照片。
					</p>
				</div>

				<div className="flex flex-col sm:flex-row gap-3 pt-2">
					{isLoggedIn ? (
						<>
							<Button
								onClick={() => router.push("/dashboard")}
								className="bg-violet-600 hover:bg-violet-700 text-white px-8 py-6 text-base font-bold shadow-lg"
							>
								<LayoutDashboard className="w-4 h-4 mr-2" />
								进入我的相册
							</Button>
							<Button
								variant="outline"
								onClick={() => router.push("/dashboard")}
								className="px-8 py-6 text-base font-bold border-zinc-300 dark:border-zinc-700"
							>
								<Plus className="w-4 h-4 mr-2" />
								创建相册
							</Button>
						</>
					) : (
						<>
							<Button
								onClick={() => router.push("/signup")}
								className="bg-violet-600 hover:bg-violet-700 text-white px-8 py-6 text-base font-bold shadow-lg"
							>
								注册账号
								<ArrowRight className="w-4 h-4 ml-2" />
							</Button>
							<Button
								variant="outline"
								onClick={() => router.push("/login")}
								className="px-8 py-6 text-base font-bold border-zinc-300 dark:border-zinc-700"
							>
								登录
							</Button>
						</>
					)}
				</div>

				<p className="text-xs text-zinc-400 dark:text-zinc-500">
					最多可免费上传 500 张照片，照片无水印。
				</p>
			</section>

			<section aria-label="使用方法" className="bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800">
				<div className="max-w-5xl mx-auto px-6 py-20">
					<div className="text-center mb-14">
						<h2 className="text-3xl sm:text-4xl font-black tracking-tight text-zinc-900 dark:text-zinc-50">
							使用方法
						</h2>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-3 gap-8">
						{[
							{
								step: "1",
								icon: Upload,
								title: "上传照片",
								desc: "把活动照片上传到相册，选择公开或受保护。公开照片可通过链接浏览，受保护照片可通过自拍查找。你也可以稍后修改可见范围。",
							},
							{
								step: "2",
								icon: ScanFace,
								title: "自动识别人脸",
								desc: "照片上传后，系统会自动识别人脸，无需手动标记或整理。",
							},
							{
								step: "3",
								icon: Share2,
								title: "分享相册链接",
								desc: "把同一个链接发给大家，每位访客都可以用自拍找出自己的照片。",
							},
						].map((item) => (
							<div
								key={item.step}
								className="relative bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-8 text-center space-y-5"
							>
								<div className="relative w-16 h-16 mx-auto">
									<div className="w-16 h-16 bg-violet-100 dark:bg-violet-900/40 rounded-2xl flex items-center justify-center">
										<item.icon className="w-7 h-7 text-violet-600 dark:text-violet-400" />
									</div>
									<span className="absolute -top-2 -right-2 w-7 h-7 bg-violet-600 text-white rounded-full flex items-center justify-center text-xs font-black shadow-md">
										{item.step}
									</span>
								</div>
								<h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
									{item.title}
								</h3>
								<p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
									{item.desc}
								</p>
							</div>
						))}
					</div>
				</div>
			</section>

			<section aria-label="功能" className="max-w-5xl mx-auto px-6 py-20">
				<div className="text-center mb-14">
					<h2 className="text-3xl sm:text-4xl font-black tracking-tight text-zinc-900 dark:text-zinc-50">
						相册功能
					</h2>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
					{[
						{
							icon: ScanFace,
							title: "人脸搜图",
							desc: "上传一张自拍，在整个相册中查找匹配的人脸。",
							color: "text-violet-500",
						},
						{
							icon: Lock,
							title: "默认受保护",
							desc: "新上传的照片默认受保护，访客通过人脸匹配查看。你也可以将照片设为公开。",
							color: "text-emerald-500",
						},
						{
							icon: Globe,
							title: "公开照片",
							desc: "场地照或大合影可以设为公开。改回受保护后，系统会为尚未扫描的照片安排扫描。",
							color: "text-blue-500",
						},
						{
							icon: Download,
							title: "打包下载",
							desc: "选择部分或全部照片，一次下载一个压缩包。",
							color: "text-amber-500",
						},
						{
							icon: Camera,
							title: "浏览器拍照",
							desc: "直接使用手机或电脑的浏览器拍摄自拍，无需安装应用。",
							color: "text-pink-500",
						},
						{
							icon: Users,
							title: "访客免注册",
							desc: "访客打开链接即可使用，无需注册账号。",
							color: "text-cyan-500",
						},
					].map((feature) => (
						<div
							key={feature.title}
							className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4"
						>
							<div className="w-11 h-11 bg-zinc-100 dark:bg-zinc-800 rounded-xl flex items-center justify-center">
								<feature.icon className={`w-5 h-5 ${feature.color}`} />
							</div>
							<h3 className="font-bold text-zinc-900 dark:text-zinc-50">
								{feature.title}
							</h3>
							<p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
								{feature.desc}
							</p>
						</div>
					))}
				</div>
			</section>

			<section aria-label="适用场景" className="bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800">
				<div className="max-w-4xl mx-auto px-6 py-20 text-center">
					<h2 className="text-3xl sm:text-4xl font-black tracking-tight text-zinc-900 dark:text-zinc-50 mb-10">
						适合哪些活动
					</h2>

					<div className="flex flex-wrap justify-center gap-3">
						{[
							"婚礼",
							"生日聚会",
							"企业活动",
							"会议论坛",
							"毕业典礼",
							"家庭团聚",
							"音乐会与节庆",
							"团队团建",
						].map((useCase) => (
							<span
								key={useCase}
								className="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-full px-5 py-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300"
							>
								<CheckCircle2 className="w-3.5 h-3.5 text-violet-500" />
								{useCase}
							</span>
						))}
					</div>
				</div>
			</section>

			<section aria-label="创建活动相册" className="max-w-3xl mx-auto px-6 py-20 text-center space-y-6">
				<h2 className="text-3xl sm:text-4xl font-black tracking-tight text-zinc-900 dark:text-zinc-50">
					{isLoggedIn
						? "准备举办下一场活动？"
						: "告别逐张发送照片"}
				</h2>
				<p className="text-zinc-500 dark:text-zinc-400 max-w-lg mx-auto">
					{isLoggedIn
						? "创建相册，上传照片，再把链接分享给大家。"
						: "大约一分钟就能建好第一个相册。"}
				</p>
				<Button
					onClick={() => router.push(isLoggedIn ? "/dashboard" : "/signup")}
					className="bg-violet-600 hover:bg-violet-700 text-white px-10 py-6 text-base font-bold shadow-lg"
				>
					{isLoggedIn ? (
						<>
							<Plus className="w-4 h-4 mr-2" />
							创建相册
						</>
					) : (
						<>
							注册账号
							<ArrowRight className="w-4 h-4 ml-2" />
						</>
					)}
				</Button>
			</section>

			<footer className="border-t border-zinc-200 dark:border-zinc-800 py-8 text-center text-xs text-zinc-400 dark:text-zinc-500 space-y-2">
				<GrabPicLogo size="sm" className="justify-center" />
				<p>© {new Date().getFullYear()} GrabPic · 活动照片分享</p>
			</footer>
		</main>
	);
}
