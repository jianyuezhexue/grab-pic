import { ImageResponse } from "next/og";
import { brandName, siteTitle } from "@/lib/brand";
import { logoSrc } from "@/lib/brandImage";

export const alt = siteTitle;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OGImage() {
	return new ImageResponse(
		<div style={{
			display: "flex", width: "100%", height: "100%", flexDirection: "column",
			alignItems: "center", justifyContent: "center", color: "#111c36",
			background: "linear-gradient(135deg, #ffffff, #dfebff)",
		}}>
			<img src={logoSrc} width={160} height={160} alt="" />
			<div style={{ fontSize: 92, fontWeight: 900, letterSpacing: "-0.05em" }}>{brandName}</div>
			<div style={{ fontSize: 36, color: "#2563ff", marginTop: 24 }}>
				活动与赛事相册 · 人脸 / 衣服 / 号码布搜图
			</div>
		</div>,
		size,
	);
}
