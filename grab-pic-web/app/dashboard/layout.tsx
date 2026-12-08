import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "我的相册",
	description:
		"创建活动相册、上传照片，并分享给访客。",
	robots: {
		index: false,
		follow: false,
	},
};

export default function DashboardLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return children;
}
