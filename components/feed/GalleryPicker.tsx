"use client";

import { useState } from "react";

const button = { minHeight: 44, borderRadius: 12, padding: "8px 16px", fontWeight: 700 };

export default function GalleryPicker({disabled, publish}: {disabled: boolean; publish: (file: File) => Promise<void>}) {
  const [photo, setPhoto] = useState<File | null>(null);
  return (
    <>
      <label>Choose a photo
        <input style={{display:"block",maxWidth:"100%"}} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={event => {
          setPhoto(event.currentTarget.files?.[0] ?? null);
          event.currentTarget.value = "";
        }} />
      </label>
      {photo && <>
        <p id="gallery-audience" style={{overflowWrap: "anywhere"}}>
          Anyone can see {photo.name} in your gallery and the public Feed once you publish it.
        </p>
        <div style={{display:"flex", gap:12, flexWrap:"wrap"}}>
          <button type="button" style={{...button, background:"#ad4000", color:"#fff"}} disabled={disabled} aria-describedby="gallery-audience"
            onClick={() => { setPhoto(null); void publish(photo); }}>Publish publicly</button>
          <button type="button" style={button} onClick={() => setPhoto(null)}>Cancel</button>
        </div>
      </>}
    </>
  );
}
