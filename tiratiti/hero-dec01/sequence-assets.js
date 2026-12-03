export function poseURL(manifest,index,base){
  const url=new URL(manifest.frames[index],base);
  const prefix=manifest.sharedPrefix;
  const revision=prefix&&index<prefix.count?prefix.revision:manifest.revision;
  if(revision)url.searchParams.set('v',revision);
  return url;
}
