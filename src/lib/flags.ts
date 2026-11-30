// The Sales, Profit & loss, Food variance (all outlets), Labour and Treeams pages, and the dashboard cards for them,
// run on generated figures until their reports are loaded. They are hidden unless this is set to 1, so what people
// see is only what came from the uploaded files. To bring them back, set NEXT_PUBLIC_SHOW_SAMPLE=1 and rebuild.
export const SHOW_SAMPLE = process.env.NEXT_PUBLIC_SHOW_SAMPLE === "1";
