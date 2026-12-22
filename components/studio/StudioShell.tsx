"use client";
import StudioSidebar from "./StudioSidebar";
import s from "./StudioShell.module.css";

export default function StudioShell({children}:{children:React.ReactNode}){
  return <div className={s.shell}><StudioSidebar/><div className={s.content}>{children}</div></div>;
}
