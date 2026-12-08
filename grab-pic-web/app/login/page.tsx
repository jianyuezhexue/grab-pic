"use client";
import { useState } from "react";
import Toast from "tdesign-mobile-react/es/toast";
import "tdesign-mobile-react/es/toast/style/index.css";
import { auth, currentUser, dashboardPath } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import GrabPicLogo from "@/components/GrabPicLogo";

export default function Login() {
	const [pending, setPending] = useState(false);
	async function login() {
		setPending(true);
		try {
			const path = dashboardPath(new URLSearchParams(location.search).get("redirect"));
			if (await currentUser()) location.replace(path);
			else await auth().signinRedirect({ state: path });
		} catch {
			setPending(false);
			Toast.error("无法打开登录页面，请重试。");
		}
	}
	return <main className="min-h-screen flex flex-col items-center justify-center gap-6 p-4">
		<GrabPicLogo size="md" />
		<p>使用积木账号登录或注册，管理你的活动相册。</p>
		<Button onClick={login} disabled={pending}>使用积木账号继续</Button>
	</main>;
}
