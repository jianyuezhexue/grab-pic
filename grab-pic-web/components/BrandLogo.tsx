import { brandName } from "@/lib/brand";
import Image from "next/image";

interface BrandLogoProps {
	size?: "sm" | "md" | "lg" | "xl";
	showText?: boolean;
	className?: string;
}

const sizeMap = {
	sm: { icon: 38, text: "text-[25px]" },
	md: { icon: 44, text: "text-[28px]" },
	lg: { icon: 56, text: "text-4xl" },
	xl: { icon: 88, text: "text-5xl" },
};

export default function BrandLogo({
	size = "md",
	showText = true,
	className = "",
}: BrandLogoProps) {
	const s = sizeMap[size];
	return (
		<span className={`inline-flex items-center gap-2.5 ${className}`}>
			<Image src="/shiying.svg" width={s.icon} height={s.icon} alt={showText ? "" : brandName} />
			{showText && (
				<span className={`${s.text} font-black tracking-[0.02em] text-[#111c36] dark:text-white`}>
					{brandName}
				</span>
			)}
		</span>
	);
}
