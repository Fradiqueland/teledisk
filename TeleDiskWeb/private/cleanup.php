<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require __DIR__.'/core.php';
$cfg=require __DIR__.'/config.php';
$db=connectDB($cfg);
clean();
echo "OK\n";
