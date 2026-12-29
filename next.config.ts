import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Lets the dev server be opened through an ngrok tunnel (webhook testing).
  // Dev only: this setting has no effect on production builds.
  allowedDevOrigins: ["*.ngrok-free.dev", "*.ngrok-free.app"],
  cacheComponents: true,
  partialPrefetching: true,
  // Pages that hold a visitor's details or carry a join token (spec 0008, AC-10).
  // Set here, not left to the render mode, so no cache ever keeps a page that
  // could hold personal values, and the token never leaves in a Referer header
  // (to Razorpay's checkout script, or any link out of the site).
  async headers() {
    const noStore = { key: "Cache-Control", value: "no-store" };
    const strictOrigin = { key: "Referrer-Policy", value: "strict-origin" };
    return [
      { source: "/book", headers: [noStore, strictOrigin] },
      { source: "/booking/:path*", headers: [noStore, strictOrigin] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
