import { UserManager, WebStorageStateStore } from "oidc-client-ts";
import type { User } from "oidc-client-ts";

let instance: UserManager;
export function auth() {
	if (!instance) {
		instance = new UserManager({
			authority: process.env.NEXT_PUBLIC_CASDOOR_ISSUER || "https://user.buildingblock.top",
			client_id: process.env.NEXT_PUBLIC_CASDOOR_CLIENT_ID || "90488213630e9deb8417",
			redirect_uri: window.location.origin + "/auth/callback",
			response_type: "code",
			scope: "openid profile email",
			automaticSilentRenew: false,
			userStore: new WebStorageStateStore({ store: window.sessionStorage }),
		});
	}
	return instance;
}

export async function currentUser() {
	const user = await auth().getUser();
	return user && !user.expired ? user : null;
}

export function watchUser(update: (user: User | null) => void) {
	let active = true;
	void currentUser().then(user => { if (active) update(user); });
	const events = auth().events;
	const cleanup = [
		events.addUserLoaded(update),
		events.addUserUnloaded(() => update(null)),
		events.addAccessTokenExpired(() => update(null)),
	];
	return () => {
		active = false;
		cleanup.forEach(remove => remove());
	};
}

export function dashboardPath(path: unknown) {
	return typeof path === "string" && /^\/dashboard(?:\/[a-zA-Z0-9_/-]*)?$/.test(path) ? path : "/dashboard";
}
