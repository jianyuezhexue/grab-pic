import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
	return {
		rules: [
			{
				userAgent: "*",
				allow: ["/", "/login", "/signup"],
				disallow: ["/dashboard", "/api/"],
			},
		],
		sitemap: "https://grabpic.buildingblock.top/sitemap.xml",
	};
}
