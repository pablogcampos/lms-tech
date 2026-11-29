const {Router}=require('express');
const {requireAuth}=require('../middlewares/auth.middleware');
const asyncHandler=require('../utils/asyncHandler');
const service=require('../services/tutor-lite.service');
const router=Router();router.use(requireAuth);
router.post('/:course/:lesson',asyncHandler(async(req,res)=>{const data=await service.ask(req.user,Number(req.params.course),Number(req.params.lesson),req.body.question);res.json({ok:true,data});}));
router.get('/:course/:lesson',asyncHandler(async(req,res)=>{res.set('Cache-Control','no-store');res.json({ok:true,data:await service.quota(req.user,Number(req.params.course),Number(req.params.lesson))});}));
module.exports=router;
