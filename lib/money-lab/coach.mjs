import {lessons,answers} from './teaching.mjs';
import {terms} from './content.mjs';

const dialog=document.createElement('dialog');
dialog.setAttribute('aria-labelledby','topic');
document.body.append(dialog);
dialog.addEventListener('close',()=>{
 dialog.querySelector('audio')?.pause();
 dialog.replaceChildren();
});
export function teach(n,host=false){
 if(dialog.open||!lessons[n])return;
 const [text,question]=lessons[n];
 dialog.innerHTML=`<small>${host?'Facilitator guide':'You found the match'} · 30 seconds</small>
 <h2 id="topic">${terms[n][0]}</h2>
 <p>${host?'Play the audio for everyone or use the example to lead the discussion.':'Listen or read. Use the pause at the end to think.'}</p>
 <audio aria-label="Listen to the lesson" controls preload="metadata" src="${window.recordings[n]}"></audio>
 <p>${text}</p><div class="prompt"><b>${host?'Ask the room':'Your turn'}</b><br>${question}</div>
 <details><summary>Compare your thinking</summary><p>${answers[n]}</p></details><form method="dialog"><button class="go">Back to Bingo</button></form>`;
 dialog.showModal();
 dialog.scrollTop=0;
}
