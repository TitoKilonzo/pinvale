import 'dotenv/config';
import express, {NextFunction, Request, Response} from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {PrismaClient} from '@prisma/client';
import {z} from 'zod';

const prisma = new PrismaClient({log: process.env.NODE_ENV === 'development' ? ['error','warn'] : ['error']});
const app = express();
const port = Number(process.env.PORT || 4000);
const secret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'development-only-change-this-secret-before-production');
if (process.env.NODE_ENV === 'production' && secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters in production');
app.disable('x-powered-by');
app.use(helmet());
// CORS must run before routes, rate limiting, and request handlers so that
// browser OPTIONS preflight requests receive the same policy as API requests.
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((value) => value.trim().replace(/\/$/, ''))
  .filter(Boolean);
const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    // Requests without an Origin header (health checks, server-to-server) are allowed.
    if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ''))) {
      return callback(null, true);
    }
    return callback(new Error(`CORS origin not allowed: ${origin}`));
  },
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204,
  credentials: false,
  maxAge: 86400,
};
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({limit:'100kb'}));
app.use('/api', rateLimit({windowMs: 15*60*1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders:false}));
app.use('/api/auth', rateLimit({windowMs:15*60*1000, limit:20, standardHeaders:'draft-7', legacyHeaders:false}));

type AuthRequest = Request & {userId?: string};
function auth(req: AuthRequest,res:Response,next:NextFunction){
  const token = req.headers.authorization?.replace(/^Bearer\s+/i,'');
  if(!token) return res.status(401).json({error:'Authentication required'});
  try { const payload = jwt.verify(token,secret) as {sub:string}; req.userId=payload.sub; next(); }
  catch { return res.status(401).json({error:'Session expired. Please sign in again.'}); }
}
const asyncRoute = (fn:(req:AuthRequest,res:Response)=>Promise<unknown>) => (req:AuthRequest,res:Response,next:NextFunction)=>{fn(req,res).catch(next)};
const taskSchema=z.object({title:z.string().trim().min(1).max(160),description:z.string().max(3000).optional().nullable(),dueAt:z.coerce.date(),startAt:z.coerce.date().optional().nullable(),priority:z.enum(['low','medium','high']).default('medium'),category:z.string().max(60).default('Personal'),projectId:z.string().optional().nullable(),completed:z.boolean().optional()});
const noteSchema=z.object({title:z.string().trim().min(1).max(120),body:z.string().max(3000).optional().nullable(),color:z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#F5DF8B'),pinned:z.boolean().optional(),completed:z.boolean().optional(),dueAt:z.coerce.date().optional().nullable(),projectId:z.string().optional().nullable()});
const projectSchema=z.object({name:z.string().trim().min(1).max(70),color:z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#E9A15B')});
app.get('/api/health',(_req,res)=>res.json({status:'ok',service:'pinvale-api',timestamp:new Date().toISOString()}));
app.post('/api/auth/register',asyncRoute(async(req,res)=>{
 const body=z.object({name:z.string().trim().min(2).max(70),email:z.string().email().max(254),password:z.string().min(10).max(128)}).parse(req.body);
 const email=body.email.toLowerCase(); if(await prisma.user.findUnique({where:{email}})) return res.status(409).json({error:'An account with this email already exists'});
 const user=await prisma.user.create({data:{name:body.name,email,passwordHash:await bcrypt.hash(body.password,12)}});
 const token=jwt.sign({},secret,{subject:user.id,expiresIn:'7d'}); res.status(201).json({token,user:{id:user.id,name:user.name,email:user.email}});
}));
app.post('/api/auth/login',asyncRoute(async(req,res)=>{
 const body=z.object({email:z.string().email(),password:z.string().min(1).max(128)}).parse(req.body);
 const user=await prisma.user.findUnique({where:{email:body.email.toLowerCase()}});
 if(!user || !(await bcrypt.compare(body.password,user.passwordHash))) return res.status(401).json({error:'Email or password is incorrect'});
 const token=jwt.sign({},secret,{subject:user.id,expiresIn:'7d'}); res.json({token,user:{id:user.id,name:user.name,email:user.email}});
}));
app.get('/api/me',auth,asyncRoute(async(req,res)=>{const user=await prisma.user.findUnique({where:{id:req.userId!},select:{id:true,name:true,email:true}});res.json({user});}));
app.get('/api/dashboard',auth,asyncRoute(async(req,res)=>{
 const now=new Date(); const start=new Date(now);start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+1);
 const [today,total,done,notes,projects]=await Promise.all([
  prisma.task.findMany({where:{userId:req.userId!,dueAt:{gte:start,lt:end}},orderBy:{dueAt:'asc'},include:{project:{select:{id:true,name:true,color:true}}}}),
  prisma.task.count({where:{userId:req.userId!,dueAt:{gte:start}}}),prisma.task.count({where:{userId:req.userId!,completed:true,dueAt:{gte:start}}}),
  prisma.note.count({where:{userId:req.userId!,pinned:true}}),prisma.project.findMany({where:{userId:req.userId!},orderBy:{createdAt:'asc'}})
 ]);res.json({today,total,done,pinnedNotes:notes,projects});
}));
app.get('/api/tasks',auth,asyncRoute(async(req,res)=>{
 const from=req.query.from?new Date(String(req.query.from)):new Date(new Date().getFullYear(),new Date().getMonth(),1);
 const to=req.query.to?new Date(String(req.query.to)):new Date(new Date().getFullYear(),new Date().getMonth()+1,1);
 const tasks=await prisma.task.findMany({where:{userId:req.userId!,dueAt:{gte:from,lt:to}},orderBy:{dueAt:'asc'},take:500,include:{project:{select:{id:true,name:true,color:true}}}});res.json({tasks});
}));
app.post('/api/tasks',auth,asyncRoute(async(req,res)=>{const data=taskSchema.parse(req.body);if(data.projectId && !await prisma.project.findFirst({where:{id:data.projectId,userId:req.userId!}}))return res.status(400).json({error:'Invalid project'});const task=await prisma.task.create({data:{...data,userId:req.userId!}});res.status(201).json({task});}));
app.patch('/api/tasks/:id',auth,asyncRoute(async(req,res)=>{const data=taskSchema.partial().parse(req.body);if(data.projectId && !await prisma.project.findFirst({where:{id:data.projectId,userId:req.userId!}}))return res.status(400).json({error:'Invalid project'});const result=await prisma.task.updateMany({where:{id:req.params.id,userId:req.userId!},data});if(!result.count)return res.status(404).json({error:'Task not found'});const task=await prisma.task.findFirst({where:{id:req.params.id,userId:req.userId!}});res.json({task});}));
app.delete('/api/tasks/:id',auth,asyncRoute(async(req,res)=>{const result=await prisma.task.deleteMany({where:{id:req.params.id,userId:req.userId!}});if(!result.count)return res.status(404).json({error:'Task not found'});res.status(204).end();}));
app.get('/api/notes',auth,asyncRoute(async(req,res)=>{const notes=await prisma.note.findMany({where:{userId:req.userId!},orderBy:[{pinned:'desc'},{updatedAt:'desc'}],take:300,include:{project:{select:{id:true,name:true,color:true}}}});res.json({notes});}));
app.post('/api/notes',auth,asyncRoute(async(req,res)=>{const data=noteSchema.parse(req.body);if(data.projectId && !await prisma.project.findFirst({where:{id:data.projectId,userId:req.userId!}}))return res.status(400).json({error:'Invalid project'});const note=await prisma.note.create({data:{...data,userId:req.userId!}});res.status(201).json({note});}));
app.patch('/api/notes/:id',auth,asyncRoute(async(req,res)=>{const data=noteSchema.partial().parse(req.body);if(data.projectId && !await prisma.project.findFirst({where:{id:data.projectId,userId:req.userId!}}))return res.status(400).json({error:'Invalid project'});const result=await prisma.note.updateMany({where:{id:req.params.id,userId:req.userId!},data});if(!result.count)return res.status(404).json({error:'Note not found'});const note=await prisma.note.findFirst({where:{id:req.params.id,userId:req.userId!}});res.json({note});}));
app.delete('/api/notes/:id',auth,asyncRoute(async(req,res)=>{const result=await prisma.note.deleteMany({where:{id:req.params.id,userId:req.userId!}});if(!result.count)return res.status(404).json({error:'Note not found'});res.status(204).end();}));
app.get('/api/projects',auth,asyncRoute(async(req,res)=>{const projects=await prisma.project.findMany({where:{userId:req.userId!},orderBy:{createdAt:'asc'}});res.json({projects});}));
app.post('/api/projects',auth,asyncRoute(async(req,res)=>{const data=projectSchema.parse(req.body);const project=await prisma.project.create({data:{...data,userId:req.userId!}});res.status(201).json({project});}));
app.delete('/api/projects/:id',auth,asyncRoute(async(req,res)=>{const result=await prisma.project.deleteMany({where:{id:req.params.id,userId:req.userId!}});if(!result.count)return res.status(404).json({error:'Project not found'});res.status(204).end();}));
app.get('/api/focus',auth,asyncRoute(async(req,res)=>{const sessions=await prisma.focusSession.findMany({where:{userId:req.userId!},orderBy:{startedAt:'desc'},take:30});res.json({sessions});}));
app.post('/api/focus',auth,asyncRoute(async(req,res)=>{const body=z.object({durationSeconds:z.number().int().min(1).max(14400),completed:z.boolean(),label:z.string().max(100).default('Focus session'),startedAt:z.coerce.date(),endedAt:z.coerce.date().optional()}).parse(req.body);const session=await prisma.focusSession.create({data:{...body,userId:req.userId!}});res.status(201).json({session});}));
app.use((err:unknown,_req:Request,res:Response,_next:NextFunction)=>{if(err instanceof z.ZodError)return res.status(400).json({error:'Validation failed',details:err.flatten()});console.error(err);res.status(500).json({error:'Something went wrong. Please try again.'});});
app.listen(port,()=>console.log(`Pinvale API listening on ${port}`));
process.on('SIGINT',async()=>{await prisma.$disconnect();process.exit(0)});
process.on('SIGTERM',async()=>{await prisma.$disconnect();process.exit(0)});
