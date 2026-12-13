import type { ProjectReceipt } from "@/lib/round-workflow";
export function ProjectFields({ stage, previous }: {
  stage:"round_one"|"final"; previous?:ProjectReceipt;
}) {
  return <>
    <label className="field">Project title<input name="title" defaultValue={previous?.title} maxLength={120} required /></label>
    <label className="field">GitHub repository<input name="repo" type="url" defaultValue={previous?.repo_url ?? ""} maxLength={500} placeholder="https://github.com/team/project" /></label>
    {stage==="final" && <label className="field">Demo link (optional)<input name="demo" type="url" defaultValue={previous?.demo_url ?? ""} maxLength={500} /></label>}
      <label className="field">Google Drive link to your PPTX or PDF
        <input name="drive" type="url" defaultValue={(stage==="round_one" ? previous?.demo_url : previous?.drive_url) ?? ""} maxLength={1000}
          placeholder="https://drive.google.com/file/d/…/view" required />
      </label>
      <p>Share your PPTX or PDF with <strong>andropedia.rmp@gmail.com</strong> as a Viewer and keep it accessible through evaluation.
        {stage==="round_one" && " Use up to eight slides, including the cover. PDF is preferred."}</p>
  </>;
}
