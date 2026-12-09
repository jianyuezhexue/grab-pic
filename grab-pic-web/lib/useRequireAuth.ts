"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { watchUser } from "@/lib/auth";

export function useRequireAuth() {
	const router = useRouter();
	const pathname = usePathname();
	const [isLoading, setIsLoading] = useState(true);
	const [displayName, setDisplayName] = useState("");
	const [isAuthenticated, setIsAuthenticated] = useState(false);

	useEffect(() => {
		return watchUser(session => {
			setIsAuthenticated(!!session);
			setDisplayName(session?.profile.name?.trim() || "");

			if (!session) {
				const redirectUrl =
					pathname && pathname !== "/"
						? `/login?redirect=${encodeURIComponent(pathname)}`
						: "/login";
				router.replace(redirectUrl);
			}
			setIsLoading(false);
		});
	}, [router, pathname]);

	return { isLoading, isAuthenticated, displayName };
}
