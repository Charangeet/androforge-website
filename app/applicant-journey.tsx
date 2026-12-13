

import { type ReactNode } from "react";
import { publicAsset } from "@/lib/public-assets";
import { TrackRealms } from "./track-realms";

export function ApplicantJourney({ problems, children }: {
  problems: Partial<Record<string,string>>; children:ReactNode;
}) {
  const artwork = ["master", "realm-edge-mask", "ai", "health", "cyber", "eco", "finance"]
    .filter(name => publicAsset(`realm-explorer/assets/${name}.webp`));
  const frameQuery = new URLSearchParams({ artwork: artwork.join(",") });
  if (publicAsset("fonts/pixelify-sans.ttf")) frameQuery.set("pixelify", "1");
  return <>
    <section className="section" id="tracks" aria-label="Hackathon tracks">
      <div id="problem-statements"><TrackRealms problems={problems} source={"/realm-explorer/index.html?" + frameQuery} /></div>
    </section>
    {children}

  </>;
}
