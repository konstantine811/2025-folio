// For the shared pointer and controls that also need a keyboard focus state.
const corner = "border-primary absolute w-3 h-3";

export function QuadCorners() {
  return (
    <>
      <span className={`${corner} top-0 left-0 border-t-1 border-l-1 rounded-tl-sm`} />
      <span className={`${corner} top-0 right-0 border-t-1 border-r-1 rounded-tr-sm`} />
      <span className={`${corner} bottom-0 left-0 border-b-1 border-l-1 rounded-bl-sm`} />
      <span className={`${corner} bottom-0 right-0 border-b-1 border-r-1 rounded-br-sm`} />
    </>
  );
}
