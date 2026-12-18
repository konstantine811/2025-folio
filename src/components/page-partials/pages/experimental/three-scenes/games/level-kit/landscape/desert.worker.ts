import { buildDesert } from "./desert.ts";
import { packField } from "./desert-data.ts";

self.onmessage = ({data}: MessageEvent<Parameters<typeof buildDesert>>) => {
  const field=packField(buildDesert(...data));
  const {position,normal,uv,index,heights}=field;
  self.postMessage(field, {transfer:[position.buffer,normal.buffer,uv.buffer,index.buffer,heights.buffer]});
};
