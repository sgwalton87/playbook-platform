import { Font } from "@react-pdf/renderer";
import path from "node:path";

Font.register({family:"Unifont",src:path.join(process.cwd(),"public/fonts/unifont.ttf")});
export const bodyFont = ["Helvetica","Unifont"];
export const boldFont = ["Helvetica-Bold","Unifont"];
