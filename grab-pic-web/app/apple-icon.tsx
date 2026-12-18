import { ImageResponse } from "next/og";
import { logoSrc } from "@/lib/brandImage";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function Icon() {
	return new ImageResponse(
		<img src={logoSrc} alt="" width={size.width} height={size.height} />,
		size,
	);
}
