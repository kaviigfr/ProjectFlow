import { proxyMessaging, type MessagingDeps } from "./messaging-proxy.ts";
type Scope={organizationId:string;direct?:boolean;conversationId?:string};
export async function proxyChat(request:Request,scope:Scope,deps:MessagingDeps){
 if(scope.direct&&scope.conversationId)return Response.json({error:"Invalid messaging scope."},{status:400,headers:{"Cache-Control":"private, no-store"}});
 return proxyMessaging(request,scope.organizationId,scope.direct?['direct']:scope.conversationId?[scope.conversationId,'messages']:[],deps);
}
