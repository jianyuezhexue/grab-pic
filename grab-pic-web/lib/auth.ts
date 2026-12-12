import { OidcClient, UserManager, WebStorageStateStore } from "oidc-client-ts";
import type { User } from "oidc-client-ts";

let instance: UserManager;
export function auth() {
	if (!instance) {
		const dev = process.env.NODE_ENV === "development";
		instance = new UserManager({
			authority: process.env.NEXT_PUBLIC_CASDOOR_ISSUER || (dev ? "http://127.0.0.1:19556" : "https://user.buildingblock.top"),
			client_id: process.env.NEXT_PUBLIC_CASDOOR_CLIENT_ID || (dev ? "upper-local" : "90488213630e9deb8417"),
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

export async function embeddedSigninRequest(path: string) {
	const client = new OidcClient(auth().settings);
	const request = await client.createSigninRequest({
		state: path,
		extraQueryParams: { popup: "1", popup_type: "iframe" },
	});
	return { url: request.url, state: request.state.id };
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
