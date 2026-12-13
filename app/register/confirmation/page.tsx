import { publicAsset } from "@/lib/public-assets";
import Confirmation from "./confirmation";

export default function ConfirmationPage() {
  return <Confirmation artwork={{
    landscape: publicAsset("forge-oath/oath-landscape.webp"),
    huddle: publicAsset("forge-oath/oath-huddle.webp"),
    sword: publicAsset("hotbar/default_tool_diamondsword.png"),
  }} />;
}
