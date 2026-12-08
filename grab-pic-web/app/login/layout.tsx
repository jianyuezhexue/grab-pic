import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "登录",
	description:
		"登录 GrabPic 管理活动相册，支持邮箱、谷歌和 GitHub 登录。",
	openGraph: {
		title: "登录 · GrabPic",
		description:
			"登录 GrabPic 管理活动相册。",
	},
	alternates: {
		canonical: "/login",
	},
};

export default function LoginLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return children;
}
