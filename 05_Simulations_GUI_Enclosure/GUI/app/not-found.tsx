import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
      <h1 className="text-[15px] font-semibold text-strong">Page not found</h1>
      <Link href="/" className="text-accent underline">
        Back to Overview
      </Link>
    </div>
  );
}
