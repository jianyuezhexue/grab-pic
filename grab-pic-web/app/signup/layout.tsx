import { brandName } from "@/lib/brand";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "注册",
	description:
		`免费注册${brandName}，开始分享活动照片。支持邮箱、谷歌和 GitHub 注册。`,
	openGraph: {
		title: `注册 · ${brandName}`,
		description:
			`免费注册${brandName}，开始分享活动照片。`,
	},
	alternates: {
		canonical: "/signup",
	},
};

export default function SignupLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return children;
}
