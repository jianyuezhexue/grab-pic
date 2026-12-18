"use client";
import { brandName } from "@/lib/brand";
import { useEffect, useRef, useState } from "react";
import Toast from "tdesign-mobile-react/es/toast";
import "tdesign-mobile-react/es/toast/style/index.css";
import { auth, currentUser, dashboardPath, embeddedSigninRequest } from "@/lib/auth";
import { Button } from "@/components/ui/button";

export default function Login() {
	const frame = useRef<HTMLIFrameElement>(null);
	const [attempt, setAttempt] = useState(0);
	const [url, setUrl] = useState<string>();
	const [status, setStatus] = useState<"loading" | "ready" | "verifying" | "retry">("loading");

	useEffect(() => {
		let active = true;
		let verifying = false;
		let request: Awaited<ReturnType<typeof embeddedSigninRequest>> | undefined;
		const path = dashboardPath(new URLSearchParams(window.location.search).get("redirect"));

		function fail(message: string) {
			if (!active) return;
			setUrl(undefined);
			setStatus("retry");
			Toast.error(message);
		}

		async function openForm() {
			try {
				if (await currentUser()) {
					if (active) window.location.replace(path);
					return;
				}
				if (!active) return;
				request = await embeddedSigninRequest(path);
				if (active) setUrl(request.url);
			} catch {
				fail("无法打开登录表单，请重试。");
			}
		}

		async function completeSignin(event: MessageEvent) {
			if (!request || verifying || event.source !== frame.current?.contentWindow) return;

			const callback = new URL(auth().settings.redirect_uri);
			const fromCasdoor = event.origin === new URL(request.url).origin && event.data?.type === "loginSuccess";
			const fromCallback = event.origin === callback.origin && event.data?.type === "grabpic:signin-callback";
			if (!fromCasdoor && !fromCallback) return;

			const result = event.data.data;
			if (result?.state !== request.state) return;
			if (typeof result.code === "string" && result.code) callback.searchParams.set("code", result.code);
			else if (fromCallback && typeof result.error === "string" && result.error) callback.searchParams.set("error", result.error);
			else return;
			callback.searchParams.set("state", request.state);

			verifying = true;
			setStatus("verifying");
			try {
				const user = await auth().signinRedirectCallback(callback.href);
				if (active) window.location.replace(dashboardPath(user.state));
			} catch {
				fail("登录验证失败，请重试。");
			}
		}

		window.addEventListener("message", completeSignin);
		void openForm();
		return () => {
			active = false;
			window.removeEventListener("message", completeSignin);
		};
	}, [attempt]);

	return (
		<main className="mx-auto flex w-full max-w-2xl flex-col items-center px-4 pb-8 pt-8 sm:pt-12">
			<h1 className="text-xl font-semibold">登录{brandName}</h1>
			{status === "loading" && <p role="status" className="mt-4 text-sm text-muted-foreground">正在加载登录表单…</p>}
			{status === "verifying" && <p role="status" className="mt-4 text-sm text-muted-foreground">正在验证登录…</p>}
			{url && (
				<iframe
					ref={frame}
					src={url}
					title="积木账号登录与注册"
					allow="publickey-credentials-get; publickey-credentials-create"
					sandbox="allow-forms allow-scripts allow-same-origin"
					hidden={status === "verifying"}
					onLoad={() => setStatus(current => current === "loading" ? "ready" : current)}
					className="mt-5 h-[clamp(32rem,75dvh,45rem)] w-full rounded-xl border bg-white"
				/>
			)}
			{status === "retry" && (
				<Button className="mt-6" onClick={() => {
					setStatus("loading");
					setAttempt(previous => previous + 1);
				}}>重试</Button>
			)}
		</main>
	);
}
