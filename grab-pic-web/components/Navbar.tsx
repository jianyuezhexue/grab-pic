"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import { auth, watchUser } from "@/lib/auth";
import { LogOut, LayoutDashboard, LogIn, Menu, X, Home } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import BrandLogo from "@/components/BrandLogo";
import ThemeToggle from "@/components/ThemeToggle";

const homeLinks = [
	["#top", "首页"],
	["#search", "搜图方式"],
	["#events", "适用场景"],
	["#guide", "使用流程"],
	["#contact", "商务合作"],
];

export default function Navbar() {
	const router = useRouter();
	const home = usePathname() === "/";
	const [isLoggedIn, setIsLoggedIn] = useState(false);
	const [userEmail, setUserEmail] = useState<string | null>(null);
	const [mobileOpen, setMobileOpen] = useState(false);
	const menuRef = useRef<HTMLDivElement>(null);

	useEffect(() => watchUser(user => {
		setIsLoggedIn(!!user);
		setUserEmail(user?.profile.email ?? null);
	}), []);

	useEffect(() => {
		const handleClick = (e: MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
				setMobileOpen(false);
			}
		};
		if (mobileOpen) document.addEventListener("mousedown", handleClick);
		return () => document.removeEventListener("mousedown", handleClick);
	}, [mobileOpen]);

	const handleLogout = async () => {
		setMobileOpen(false);
		await auth().removeUser();
		router.push("/login");
	};

	const navigate = (path: string) => {
		setMobileOpen(false);
		router.push(path);
	};

	return (
		<nav
			ref={menuRef}
			className="sticky top-0 z-40 w-full bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl"
		>
			<div className={`mx-auto flex items-center justify-between ${home ? "max-w-[1248px] px-5 sm:px-8 h-16 lg:h-[76px]" : "max-w-7xl h-16 px-4 sm:px-6 lg:px-8"}`}>
				<Link
					href={isLoggedIn ? "/dashboard" : "/"}
					onClick={() => setMobileOpen(false)}
					className="inline-flex transition-transform hover:scale-[1.02] active:scale-[0.98]"
				>
					<BrandLogo size="sm" />
				</Link>

				{home && (
					<div className="hidden lg:flex gap-6 xl:gap-10 text-[15px] font-medium text-slate-600 dark:text-slate-300">
						{homeLinks.map(([href, label]) => (
							<a key={href} href={href} className="py-2 hover:text-blue-600 dark:hover:text-blue-400">{label}</a>
						))}
					</div>
				)}

				<div className={`${home ? "hidden lg:flex" : "hidden sm:flex"} items-center gap-2`}>
					{isLoggedIn && userEmail && (
						<span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium truncate max-w-44 bg-zinc-100 dark:bg-zinc-800/60 px-3 py-1.5 rounded-full">
							{userEmail}
						</span>
					)}

					{!home && (
						<Button
							variant="ghost"
							size="sm"
							onClick={() => navigate("/")}
							className="text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
						>
							<Home className="w-4 h-4 mr-1.5" />
							首页
						</Button>
					)}

					{isLoggedIn ? (
						<>
							<Button
								variant="ghost"
								size="sm"
								onClick={() => navigate("/dashboard")}
								className="text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
							>
								<LayoutDashboard className="w-4 h-4 mr-1.5" />
								我的相册
							</Button>

							<Button
								variant="ghost"
								size="sm"
								onClick={handleLogout}
								className="text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
							>
								<LogOut className="w-4 h-4 mr-1.5" />
								退出登录
							</Button>
						</>
					) : (
						<>
							<Button
								variant="ghost"
								size="sm"
								onClick={() => navigate("/login")}
								className="text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
							>
								{!home && <LogIn className="w-4 h-4 mr-1.5" />}
								登录
							</Button>
							<Button
								size="sm"
								onClick={() => navigate("/signup")}
								className={`bg-[#2563ff] hover:bg-blue-700 text-white ${home ? "h-10 rounded-full px-5" : ""}`}
							>
								开始使用
							</Button>
						</>
					)}
					<div className="mx-2 w-px h-5 bg-zinc-200 dark:bg-zinc-700" />
					<ThemeToggle />
				</div>

				<button
					onClick={() => setMobileOpen((prev) => !prev)}
					className={`${home ? "lg:hidden" : "sm:hidden"} p-2 -mr-2 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors`}
					aria-expanded={mobileOpen}
					aria-label="切换菜单"
				>
					{mobileOpen ? (
						<X className="w-5 h-5" />
					) : (
						<Menu className="w-5 h-5" />
					)}
				</button>
			</div>

			{mobileOpen && (
				<div className={`${home ? "lg:hidden" : "sm:hidden"} absolute max-h-[calc(100dvh-4rem)] overflow-y-auto w-full bg-white dark:bg-zinc-950 px-4 pb-4 pt-3 space-y-2`}>
					{home && homeLinks.map(([href, label]) => (
						<a key={href} href={href} onClick={() => setMobileOpen(false)} className="block px-3 py-2 text-sm font-medium">{label}</a>
					))}
					{isLoggedIn && userEmail && (
						<p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium truncate px-3 py-2 bg-zinc-100 dark:bg-zinc-800/60 rounded-xl">
							{userEmail}
						</p>
					)}

					{!home && (
						<button
							onClick={() => navigate("/")}
							className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
						>
							<Home className="w-4 h-4" />
							首页
						</button>
					)}

					{isLoggedIn ? (
						<>
							<button
								onClick={() => navigate("/dashboard")}
								className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
							>
								<LayoutDashboard className="w-4 h-4" />
								我的相册
							</button>

							<button
								onClick={handleLogout}
								className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors"
							>
								<LogOut className="w-4 h-4" />
								退出登录
							</button>
						</>
					) : (
						<>
							<button
								onClick={() => navigate("/login")}
								className="flex items-center gap-2 w-full text-left px-3 py-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
							>
								<LogIn className="w-4 h-4" />
								登录
							</button>
							<Button
								onClick={() => navigate("/signup")}
								className="w-full bg-[#2563ff] hover:bg-blue-700 text-white font-semibold py-2.5"
							>
								开始使用
							</Button>
						</>
					)}
					<div className="pt-2 mt-1 flex items-center justify-between px-3">
						<span className="text-xs text-zinc-400">外观</span>
						<ThemeToggle />
					</div>
				</div>
			)}
		</nav>
	);
}
