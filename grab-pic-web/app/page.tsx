"use client";

import { brandName } from "@/lib/brand";
import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
	ArrowRight, ArrowUp, Check, CircleHelp, Copy, Hash, Flag, GraduationCap,
	Heart, Mail, PartyPopper, Phone, ScanFace, Shirt, Sparkles, Tickets, Users,
} from "lucide-react";
import Toast from "tdesign-mobile-react/es/toast";
import "tdesign-mobile-react/es/toast/style/index.css";
import { watchUser } from "@/lib/auth";
import BrandLogo from "@/components/BrandLogo";
import styles from "./home.module.css";

const methods = [
	{
		key: "face", label: "人脸", icon: ScanFace,
		description: "拍一张自拍或上传正脸照，在整本相册里找到有你的照片。",
	},
	{
		key: "shirt", label: "衣服", icon: Shirt,
		description: "拍下或框选当天穿的上衣，查找穿着相似的照片，侧身和背影也能搜。",
	},
	{
		key: "bib", label: "号码布", icon: Hash,
		description: "输入号码布上的参赛号码，如 A1024 或 1024，查找对应的公开赛事照片。",
	},
] as const;

const events = [
	[Flag, "赛事活动", "马拉松、越野赛、运动会"],
	[Heart, "婚礼", "婚礼仪式、婚宴、亲友合影"],
	[GraduationCap, "毕业典礼", "拨穗仪式、班级照、校园合影"],
	[Users, "企业活动", "会议论坛、年会、团队团建"],
	[PartyPopper, "亲友聚会", "生日聚会、家庭团聚"],
	[Tickets, "音乐会与节庆", "现场演出、音乐节、庆典"],
] as const;

const steps = [
	["创建相册，上传照片", "照片默认受保护。你可以将部分照片设为公开，并按活动需要开启衣服或号码布搜图。"],
	["分享链接或二维码", "把相册链接发到活动群，或在现场展示二维码。访客打开相册，无需注册。"],
	["找出照片，打包下载", "访客选择相册支持的搜图方式，找到自己的照片后，即可单张保存或批量下载。"],
];

function SearchPreview() {
	const [mode, setMode] = useState<typeof methods[number]["key"]>("face");
	return (
		<div className={styles.preview} role="group" aria-label="切换搜图方式，预览照片中的识别区域">
			<div className={styles.stack} aria-hidden="true">
				<svg className={styles.rays} viewBox="0 0 60 54" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round">
					<path d="M6 40 22 45M19 13 36 33M50 5 49 24" />
				</svg>
				<svg className={styles.star} viewBox="0 0 70 72" fill="#ffbb22">
					<path d="M27 11Q30 37 54 40Q30 43 27 69Q24 43 0 40Q24 37 27 11M56 0Q57 13 69 15Q57 17 56 30Q54 17 43 15Q54 13 56 0"/>
				</svg>
				<div className={`${styles.print} ${styles.wedding}`}>
					<Image src="/home/wedding.webp" width={644} height={808} alt="" unoptimized />
				</div>
				<div className={`${styles.print} ${styles.graduation}`}>
					<Image src="/home/graduation.webp" width={644} height={808} alt="" unoptimized />
				</div>
				<div className={`${styles.print} ${styles.runner}`}>
					<Image src="/home/race.webp" width={644} height={808} alt="" unoptimized preload />
					<svg viewBox="0 0 100 100" preserveAspectRatio="none" className={styles.focus} data-mode={mode}>
						<path fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" vectorEffect="non-scaling-stroke"
							d="M21 2H10Q2 2 2 10V21M79 2H90Q98 2 98 10V21M2 79V90Q2 98 10 98H21M98 79V90Q98 98 90 98H79" />
					</svg>
				</div>
			</div>
			<div className={styles.switcher}>
				{methods.map(({ key, label, icon: Icon }) => (
					<button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>
						<Icon size={20} />{label}
					</button>
				))}
			</div>
			<span className="sr-only" aria-live="polite">{methods.find(item => item.key === mode)?.description}</span>
		</div>
	);
}

const channels = [
	{ label: "联系电话", value: "15848606970", icon: Phone, protocol: "tel" },
	{ label: "合作邮箱", value: "490513975@qq.com", icon: Mail, protocol: "mailto" },
];

function BusinessContact() {
	async function copyContact(label: string, value: string) {
		try {
			await navigator.clipboard.writeText(value);
			Toast.success(`${label}已复制`);
		} catch {
			Toast.error("复制失败，请手动复制");
		}
	}

	return (
		<section id="contact" aria-labelledby="contact-title" className={`${styles.section} ${styles.contact}`}>
			<div className={styles.wrap}>
				<div className={styles.intro}>
					<h2 id="contact-title">
						商务合作
						<svg aria-hidden="true" viewBox="0 0 144 64" fill="none">
							<path d="M3 49C28 64 69 47 56 31S20 52 58 55Q80 57 96 32" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="5 6"/>
							<path d="M88 21 139 4 122 49 108 33 101 43 100 30Z" fill="#2563ff" stroke="#2563ff" strokeWidth="4" strokeLinejoin="round"/>
							<path d="M99 29 133 9 106 33 101 43Z" fill="#a6d3ff"/>
							<path d="M72 8V20M66 14H78" stroke="#ffbb22" strokeWidth="4" strokeLinecap="round"/>
						</svg>
					</h2>
					<p>需要为大型赛事或企业活动分发照片？<br />欢迎通过电话、邮件或微信洽谈合作。</p>
				</div>
				<div className={styles.contacts}>
					<div className={styles.channels}>
						{channels.map(({ label, value, icon: Icon, protocol }) => (
							<div className={styles.channel} key={label}>
								<Icon size={23} />
								<div>
									<p>{label}</p>
									<a href={`${protocol}:${value}`}>{value}</a>
								</div>
								<button type="button" aria-label={`复制${label}`} onClick={() => copyContact(label, value)}>
									<Copy size={15} />复制
								</button>
							</div>
						))}
					</div>
					<figure>
						<Image src="/home/business-wechat.png" alt={`${brandName}商务微信二维码`} width={974} height={974} unoptimized />
						<figcaption>扫码添加商务微信</figcaption>
					</figure>
				</div>
			</div>
		</section>
	);
}

export default function Home() {
	const [isLoggedIn, setIsLoggedIn] = useState(false);
	useEffect(() => watchUser(user => setIsLoggedIn(!!user)), []);

	const action = (
		<Link className={styles.action} href={isLoggedIn ? "/dashboard" : "/signup"}>
			{isLoggedIn ? "我的相册" : "免费创建相册"} <ArrowRight size={19} />
		</Link>
	);

	return (
		<main id="top" className={styles.page}>
			<section className={styles.hero} aria-label={`${brandName}活动相册`}>
				<div className={styles.wrap}>
					<div className={styles.copy}>
						<p className={styles.eyebrow}><Sparkles size={17} />AI 智能活动相册</p>
						<h1>万千照片中，<br /><span>一眼找到你
							<svg aria-hidden="true" viewBox="0 0 230 19" fill="#ffc637">
								<path d="M3 12Q92 -5 212 5Q230 7 228 13Q91 7 5 18Q-1 18 3 12"/>
							</svg>
						</span></h1>
						<p className={styles.lead}>一个链接分享整场活动，访客无需注册。<br />用自拍、衣服或号码布，找到自己的照片。</p>
						<div className={styles.actions}>
							{action}
							<a href="#guide" className={styles.secondary}><CircleHelp size={18} /> 如何使用</a>
						</div>
						<p className={styles.perks}><Check size={16} /> 免费上传 500 张照片 <Check size={16} /> 无水印</p>
					</div>
					<SearchPreview />
				</div>
			</section>

			<section id="search" className={styles.section}>
				<div className={styles.wrap}>
					<h2>三种搜图方式</h2>
					<div className={styles.grid}>
						{methods.map(({ key, label, description, icon: Icon }) => (
							<article key={key} className={styles.method} data-mode={key}>
								<Icon size={25} />
								<h3>{label}搜图</h3>
								<p>{description}</p>
								<Image src={`/home/${key}.svg`} alt="" width={132} height={132} />
							</article>
						))}
					</div>
					<p className={styles.note}>衣服和号码布搜图由相册创建者按需开启。</p>
				</div>
			</section>

			<section id="events" className={`${styles.section} ${styles.events}`}>
				<div className={styles.wrap}>
					<h2>适用场景</h2>
					<div className={styles.grid}>
						{events.map(([Icon, name, examples]) => (
							<article key={name}>
								<Icon size={25} />
								<div><h3>{name}</h3><p>{examples}</p></div>
							</article>
						))}
					</div>
				</div>
			</section>

			<section id="guide" className={`${styles.section} ${styles.guide}`}>
				<div className={styles.wrap}>
					<h2>如何分享活动照片</h2>
					<ol className={styles.grid}>
						{steps.map(([title, description], index) => (
							<li key={title}>
								<span>0{index + 1}</span>
								<h3>{title}</h3>
								<p>{description}</p>
							</li>
						))}
					</ol>
					{action}
				</div>
			</section>

			<BusinessContact />

			<footer>
				<div className={styles.wrap}>
					<BrandLogo size="sm" />
					<p>© {new Date().getFullYear()} {brandName}</p>
					<a href="#top" aria-label="返回顶部"><ArrowUp size={20} /></a>
				</div>
			</footer>
		</main>
	);
}
