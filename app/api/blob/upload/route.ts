import { handleUpload,type HandleUploadBody } from '@vercel/blob/client';
import { AppError } from '../../../../lib/errors';
import { inWorkspace } from '../../../../lib/workspace-scope';
import { authorize } from '../../../../lib/auth';
import { requireFile } from '../../../../lib/files';
export const runtime='nodejs';
export async function POST(request:Request) {
  try {
    const body=await request.json() as HandleUploadBody;
    const result=await handleUpload({body,request,onBeforeGenerateToken:async(pathname,clientPayload)=>{
      const scope = authorize(request);
      const id=JSON.parse(clientPayload||'{}').id;
      const file=await inWorkspace(scope, () => requireFile(id, false));
      if(file.status!=='pending'||pathname!==file.path)throw Error('Invalid upload intent.');
      return {allowedContentTypes:[file.mime],maximumSizeInBytes:file.bytes,addRandomSuffix:false,validUntil:Math.min(Date.now()+15*60000,scope?.guestExpiresAt ?? Infinity),tokenPayload:JSON.stringify({id:file.id})};
    },onUploadCompleted:async()=>{/* Completion is validated against the stored intent in /api/uploads/complete. */}});
    return Response.json(result);
  }catch(error){
    if (error instanceof AppError) return Response.json({error:error.message},{status:error.status});
    return Response.json({error:'Upload could not be authorized. Sign in and choose the file again.'},{status:400});}
}
