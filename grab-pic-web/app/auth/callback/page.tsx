"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Toast from "tdesign-mobile-react/es/toast";
import "tdesign-mobile-react/es/toast/style/index.css";
import { auth, dashboardPath } from "@/lib/auth";

export default function Callback() {
	const started = useRef(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		if (window.parent !== window) {
			const params = new URLSearchParams(window.location.search);
			window.history.replaceState(null, "", "/auth/callback");
			window.parent.postMessage({
				type: "grabpic:signin-callback",
				data: { code: params.get("code"), error: params.get("error"), state: params.get("state") },
			}, window.location.origin);
			return;
		}
		void auth().signinRedirectCallback().then(user => {
			window.location.replace(dashboardPath(user.state));
		}).catch(() => {
			window.history.replaceState(null, "", "/auth/callback");
			setFailed(true);
			Toast.error("登录验证失败，请重试。");
		});
	}, []);
	return <main className="p-8 text-center">{failed ? <Link href="/login">重试</Link> : "正在验证登录…"}</main>;
}
