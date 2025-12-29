// 游戏配置
const CONFIG = {
    GAME_DURATION: 60,
    BALLOON_SCORE: 10,
    BUBBLE_SCORE: 5,
    BOMB_PENALTY: -20,
    NOSE_CURSOR_RADIUS: 15,
    SPAWN_INTERVAL: 1500,
    DIFFICULTY_INCREASE_INTERVAL: 10000,
    INITIAL_BALLOON_SPEED: 2,
    INITIAL_BUBBLE_SPEED: 1,
};

// 游戏状态
const GameState = {
    MENU: 'menu',
    PLAYING: 'playing',
    PAUSED: 'paused',
    ENDED: 'ended'
};

// 游戏元素类型
const ElementType = {
    BALLOON: 'balloon',
    BUBBLE: 'bubble',
    BOMB: 'bomb'
};

// 主游戏类
class Game {
    constructor() {
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.video = document.getElementById('video');
        this.state = GameState.MENU;
        this.score = 0;
        this.timeLeft = CONFIG.GAME_DURATION;
        this.elements = [];
        this.particles = [];
        this.spawnInterval = CONFIG.SPAWN_INTERVAL;
        this.balloonSpeed = CONFIG.INITIAL_BALLOON_SPEED;
        this.bubbleSpeed = CONFIG.INITIAL_BUBBLE_SPEED;
        this.nosePosition = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        this.lastTime = 0;
        this.faceDetected = false;  // 添加面部检测状态
        this.lastBoundingBox = null;  // 保存边界框用于调试
        this.spawnTimer = 0;
        this.difficultyTimer = 0;
        this.gameLoopId = null;
        
        this.faceDetection = null;
        this.camera = null;
        
        this.initCanvas();
        this.setupEventListeners();
    }
    
    initCanvas() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;

        console.log('画布初始化:', { width: this.canvas.width, height: this.canvas.height });

        // 初始化鼻子位置到画布中心
        this.nosePosition = { x: this.canvas.width / 2, y: this.canvas.height / 2 };

        window.addEventListener('resize', () => {
            const oldWidth = this.canvas.width;
            const oldHeight = this.canvas.height;

            this.canvas.width = window.innerWidth;
            this.canvas.height = window.innerHeight;

            console.log('画布调整大小:', { old: { width: oldWidth, height: oldHeight }, new: { width: this.canvas.width, height: this.canvas.height } });

            // 更新鼻子位置到新画布的中心
            if (this.nosePosition.x === 0 && this.nosePosition.y === 0) {
                this.nosePosition = { x: this.canvas.width / 2, y: this.canvas.height / 2 };
            }
        });
    }
    
    setupEventListeners() {
        document.getElementById('startBtn').addEventListener('click', () => this.startGame());
        document.getElementById('pauseBtn').addEventListener('click', () => this.togglePause());
        document.getElementById('resumeBtn').addEventListener('click', () => this.togglePause());
        document.getElementById('restartBtn').addEventListener('click', () => this.restartGame());
        document.getElementById('playAgainBtn').addEventListener('click', () => this.restartGame());
    }
    
    async initFaceDetection() {
        document.getElementById('loadingScreen').style.display = 'flex';
        
        // 添加超时机制
        const timeout = new Promise((_, reject) => {
            setTimeout(() => reject(new Error('初始化超时（30秒）')), 30000);
        });
        
        try {
            // 检查 MediaPipe 是否加载成功
            if (typeof FaceDetection === 'undefined') {
                throw new Error('MediaPipe Face Detection 未加载');
            }
            
            console.log('开始初始化 MediaPipe Face Detection');
            
            // 初始化摄像头（先启动摄像头，这样模型加载时用户可以看到进展）
            console.log('请求摄像头权限...');
            const stream = await Promise.race([
                navigator.mediaDevices.getUserMedia({
                    video: {
                        width: { ideal: 640 },
                        height: { ideal: 480 },
                        facingMode: 'user'
                    }
                }),
                timeout
            ]);
            
            this.video.srcObject = stream;
            console.log('摄像头流已设置');
            
            // 等待视频元素加载
            await Promise.race([
                new Promise((resolve) => {
                    if (this.video.readyState >= this.video.HAVE_FUTURE_DATA) {
                        resolve();
                    } else {
                        this.video.onloadedmetadata = () => resolve();
                    }
                }),
                timeout
            ]);
            
            console.log('视频已加载:', {
                width: this.video.videoWidth,
                height: this.video.videoHeight
            });
            
            // 初始化 MediaPipe Face Detection
            console.log('创建 FaceDetection 实例...');
            this.faceDetection = new FaceDetection({
                locateFile: (file) => {
                    console.log('加载模型文件:', file);
                    return `https://cdn.jsdelivr.net/npm/@mediapipe/face_detection/${file}`;
                }
            });
            
            console.log('设置选项...');
            this.faceDetection.setOptions({
                model: 'short',
                minDetectionConfidence: 0.5
            });
            
            console.log('设置结果回调...');
            this.faceDetection.onResults((results) => this.onFaceDetectionResults(results));
            
            // 初始化摄像头工具
            console.log('初始化 Camera...');
            this.camera = new Camera(this.video, {
                onFrame: async () => {
                    try {
                        await this.faceDetection.send({ image: this.video });
                    } catch (error) {
                        console.error('面部检测错误:', error);
                    }
                },
                width: 640,
                height: 480
            });
            
            console.log('启动摄像头...');
            await Promise.race([this.camera.start(), timeout]);
            console.log('摄像头启动成功');
            
            document.getElementById('loadingScreen').style.display = 'none';
            return true;
        } catch (error) {
            console.error('面部检测初始化失败:', error);
            document.getElementById('loadingScreen').style.display = 'none';
            
            let errorMessage = '初始化失败: ' + error.message;
            
            if (error.message.includes('Face Detection')) {
                errorMessage += '\n\nMediaPipe 模型加载失败，请检查网络连接。';
            } else if (error.name === 'NotAllowedError') {
                errorMessage = '摄像头访问被拒绝，请允许摄像头权限后刷新页面。';
            } else if (error.name === 'NotFoundError') {
                errorMessage = '未找到摄像头设备。';
            } else if (error.name === 'NotReadableError') {
                errorMessage = '摄像头可能被其他应用占用。';
            } else if (error.message.includes('超时')) {
                errorMessage += '\n\n可能原因：\n1. 网络连接问题\n2. CDN 访问受限\n3. 防火墙阻止\n\n建议：\n- 检查网络连接\n- 尝试使用 VPN\n- 刷新页面重试';
            }
            
            alert(errorMessage);
            return false;
        }
    }
    
    onFaceDetectionResults(results) {
        console.log('=== 面部检测结果 ===', results);
        
        if (results.detections && results.detections.length > 0) {
            const detection = results.detections[0];
            console.log('检测结果:', detection);
            
            // MediaPipe Face Detection 返回的是边界框
            // 坐标是归一化的（0-1），相对于图像尺寸
            if (detection.boundingBox) {
                this.faceDetected = true;
                const bbox = detection.boundingBox;
                this.lastBoundingBox = { ...bbox };
                
                console.log('边界框（归一化）:', bbox);
                
                // 计算鼻子位置（边界框中心）
                const noseXNorm = bbox.xCenter || (bbox.x + bbox.width / 2);
                const noseYNorm = bbox.yCenter || (bbox.y + bbox.height / 2);
                
                console.log('鼻子归一化坐标:', { noseXNorm, noseYNorm });
                
                // 获取实际绘制参数
                const videoWidth = this.video.videoWidth;
                const videoHeight = this.video.videoHeight;
                
                console.log('视频尺寸:', { videoWidth, videoHeight });
                
                // 计算视频缩放和居中（与 drawBackground 相同的逻辑）
                const canvasRatio = this.canvas.width / this.canvas.height;
                const videoRatio = videoWidth / videoHeight;
                
                let drawWidth, drawHeight, drawX, drawY;
                
                if (canvasRatio > videoRatio) {
                    drawWidth = this.canvas.width;
                    drawHeight = drawWidth / videoRatio;
                    drawX = 0;
                    drawY = (this.canvas.height - drawHeight) / 2;
                } else {
                    drawHeight = this.canvas.height;
                    drawWidth = drawHeight * videoRatio;
                    drawX = (this.canvas.width - drawWidth) / 2;
                    drawY = 0;
                }
                
                console.log('绘制参数:', { drawWidth, drawHeight, drawX, drawY, canvasRatio, videoRatio });
                
                // 保存绘制参数用于调试
                this.drawParams = { drawWidth, drawHeight, drawX, drawY, videoWidth, videoHeight };
                
                // 直接使用归一化坐标映射到画布
                // 归一化坐标 0-1 对应 drawWidth-drawHeight
                let mappedX = drawX + noseXNorm * drawWidth;
                let mappedY = drawY + noseYNorm * drawHeight;
                
                console.log('映射后坐标（未镜像）:', { mappedX, mappedY });
                
                // 考虑镜像翻转：反转x坐标
                this.nosePosition.x = this.canvas.width - mappedX;
                this.nosePosition.y = mappedY;
                
                console.log('最终鼻子位置:', this.nosePosition);
            }
        } else {
            this.faceDetected = false;
        }
    }
    
    async startGame() {
        // 初始化面部检测
        const initialized = await this.initFaceDetection();
        if (!initialized) return;
        
        // 重置游戏状态
        this.score = 0;
        this.timeLeft = CONFIG.GAME_DURATION;
        this.elements = [];
        this.particles = [];
        this.spawnInterval = CONFIG.SPAWN_INTERVAL;
        this.balloonSpeed = CONFIG.INITIAL_BALLOON_SPEED;
        this.bubbleSpeed = CONFIG.INITIAL_BUBBLE_SPEED;
        
        // 更新UI
        this.updateScoreDisplay();
        this.updateTimerDisplay();
        
        // 隐藏开始屏幕，显示游戏界面
        document.getElementById('startScreen').style.display = 'none';
        document.getElementById('gameScreen').style.display = 'block';
        document.getElementById('endScreen').style.display = 'none';
        document.getElementById('pauseScreen').style.display = 'none';
        
        // 设置游戏状态
        this.state = GameState.PLAYING;
        
        // 启动游戏循环
        this.lastTime = performance.now();
        this.gameLoopId = requestAnimationFrame((time) => this.gameLoop(time));
        
        // 启动倒计时
        this.startTimer();
    }
    
    togglePause() {
        if (this.state === GameState.PLAYING) {
            this.state = GameState.PAUSED;
            document.getElementById('pauseScreen').style.display = 'flex';
        } else if (this.state === GameState.PAUSED) {
            this.state = GameState.PLAYING;
            document.getElementById('pauseScreen').style.display = 'none';
            this.lastTime = performance.now();
            this.gameLoopId = requestAnimationFrame((time) => this.gameLoop(time));
        }
    }
    
    restartGame() {
        if (this.camera) {
            this.camera.stop();
        }
        if (this.gameLoopId) {
            cancelAnimationFrame(this.gameLoopId);
        }
        clearInterval(this.timerInterval);
        
        this.startGame();
    }
    
    startTimer() {
        clearInterval(this.timerInterval);
        this.timerInterval = setInterval(() => {
            if (this.state === GameState.PLAYING) {
                this.timeLeft--;
                this.updateTimerDisplay();
                
                if (this.timeLeft <= 0) {
                    this.endGame();
                }
            }
        }, 1000);
    }
    
    updateScoreDisplay() {
        document.getElementById('score').textContent = this.score;
    }
    
    updateTimerDisplay() {
        document.getElementById('timer').textContent = this.timeLeft;
    }
    
    gameLoop(currentTime) {
        if (this.state !== GameState.PLAYING) {
            console.log('游戏循环停止，状态:', this.state);
            return;
        }
        
        try {
            const deltaTime = currentTime - this.lastTime;
            this.lastTime = currentTime;
            
            // 每60帧打印一次调试信息
            if (!this.loopCounter) this.loopCounter = 0;
            this.loopCounter++;
            
            if (this.loopCounter % 60 === 0) {
                console.log('游戏循环运行中', {
                    deltaTime: Math.round(deltaTime),
                    fps: Math.round(1000/deltaTime),
                    elements: this.elements.length,
                    particles: this.particles.length,
                    nosePos: this.nosePosition
                });
            }
            
            // 更新游戏逻辑
            this.update(deltaTime);
            
            // 渲染游戏
            this.render();
            
            // 继续游戏循环
            this.gameLoopId = requestAnimationFrame((time) => this.gameLoop(time));
        } catch (error) {
            console.error('游戏循环错误:', error);
            console.error('错误堆栈:', error.stack);
        }
    }
    
    update(deltaTime) {
        // 生成新元素
        this.spawnTimer += deltaTime;
        if (this.spawnTimer >= this.spawnInterval) {
            console.log('生成新元素，当前元素数:', this.elements.length);
            this.spawnElement();
            this.spawnTimer = 0;
        }
        
        // 增加难度
        this.difficultyTimer += deltaTime;
        if (this.difficultyTimer >= CONFIG.DIFFICULTY_INCREASE_INTERVAL) {
            console.log('增加难度');
            this.increaseDifficulty();
            this.difficultyTimer = 0;
        }
        
        // 更新元素位置
        this.elements.forEach(element => {
            element.update(deltaTime);
        });
        
        // 更新粒子效果
        this.particles.forEach(particle => {
            particle.update(deltaTime);
        });
        
        // 碰撞检测
        this.checkCollisions();
        
        // 移除超出屏幕的元素
        const beforeFilter = this.elements.length;
        this.elements = this.elements.filter(element =>
            !element.isOffScreen(this.canvas.height)
        );
        if (this.elements.length !== beforeFilter) {
            console.log('移除超出屏幕的元素:', beforeFilter, '->', this.elements.length);
        }
        
        // 移除结束的粒子
        this.particles = this.particles.filter(particle =>
            particle.life > 0
        );
    }
    
    spawnElement() {
        const x = Math.random() * (this.canvas.width - 100) + 50;
        const type = this.getRandomElementType();
        
        let element;
        if (type === ElementType.BALLOON) {
            element = new Balloon(x, this.canvas.height + 50, this.balloonSpeed);
        } else if (type === ElementType.BUBBLE) {
            element = new Bubble(x, this.canvas.height + 50, this.bubbleSpeed);
        } else {
            element = new Bomb(x, this.canvas.height + 50, this.balloonSpeed);
        }
        
        this.elements.push(element);
    }
    
    getRandomElementType() {
        const rand = Math.random();
        if (rand < 0.6) {
            return ElementType.BALLOON;
        } else if (rand < 0.9) {
            return ElementType.BUBBLE;
        } else {
            return ElementType.BOMB;
        }
    }
    
    increaseDifficulty() {
        this.spawnInterval = Math.max(500, this.spawnInterval - 100);
        this.balloonSpeed += 0.5;
        this.bubbleSpeed += 0.25;
    }
    
    checkCollisions() {
        this.elements.forEach((element, index) => {
            const distance = Math.sqrt(
                Math.pow(element.x - this.nosePosition.x, 2) + 
                Math.pow(element.y - this.nosePosition.y, 2)
            );
            
            if (distance < element.radius + CONFIG.NOSE_CURSOR_RADIUS) {
                this.handleCollision(element, index);
            }
        });
    }
    
    handleCollision(element, index) {
        // 创建粒子效果
        this.createExplosion(element.x, element.y, element.color);
        
        // 更新分数
        if (element.type === ElementType.BALLOON) {
            this.score += CONFIG.BALLOON_SCORE;
        } else if (element.type === ElementType.BUBBLE) {
            this.score += CONFIG.BUBBLE_SCORE;
        } else if (element.type === ElementType.BOMB) {
            this.score += CONFIG.BOMB_PENALTY;
        }
        
        this.updateScoreDisplay();
        
        // 移除元素
        this.elements.splice(index, 1);
    }
    
    createExplosion(x, y, color) {
        const particleCount = 15;
        for (let i = 0; i < particleCount; i++) {
            this.particles.push(new Particle(x, y, color));
        }
    }
    
    render() {
        // 静态计数器，避免日志过多
        this.frameCount = (this.frameCount || 0) + 1;

        try {
            // 清空画布
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

            // 每100帧打印一次
            if (this.frameCount % 100 === 0) {
                console.log('渲染帧:', this.frameCount, '元素数:', this.elements.length, '鼻子位置:', this.nosePosition);
            }

            // 绘制背景
            this.drawBackground();

            // 绘制游戏元素
            this.elements.forEach(element => {
                element.draw(this.ctx);
            });

            // 绘制粒子效果
            this.particles.forEach(particle => {
                particle.draw(this.ctx);
            });

            // 绘制鼻子光标
            this.drawNoseCursor();

            // 绘制调试信息
            this.drawDebugInfo();

            // 绘制边界框（调试用）
            if (this.lastBoundingBox && this.drawParams) {
                this.drawBoundingBox();
            }
        } catch (error) {
            console.error('渲染错误:', error);
            console.error('错误堆栈:', error.stack);
        }
    }
    
    drawBackground() {
        // 绘制摄像头画面作为背景
        if (this.video.readyState === this.video.HAVE_ENOUGH_DATA) {
            const videoWidth = this.video.videoWidth;
            const videoHeight = this.video.videoHeight;

            try {
                // 计算视频缩放和居中
                const canvasRatio = this.canvas.width / this.canvas.height;
                const videoRatio = videoWidth / videoHeight;

                let drawWidth, drawHeight, drawX, drawY;

                if (canvasRatio > videoRatio) {
                    // 画布更宽，以画布宽度为准
                    drawWidth = this.canvas.width;
                    drawHeight = drawWidth / videoRatio;
                    drawX = 0;
                    drawY = (this.canvas.height - drawHeight) / 2;
                } else {
                    // 画布更高，以画布高度为准
                    drawHeight = this.canvas.height;
                    drawWidth = drawHeight * videoRatio;
                    drawX = (this.canvas.width - drawWidth) / 2;
                    drawY = 0;
                }

                // 镜像翻转摄像头画面
                this.ctx.save();
                this.ctx.translate(this.canvas.width, 0);
                this.ctx.scale(-1, 1);
                this.ctx.drawImage(this.video, 0, 0, videoWidth, videoHeight,
                                 this.canvas.width - drawX - drawWidth, drawY, drawWidth, drawHeight);
                this.ctx.restore();
            } catch (error) {
                console.error('绘制背景失败:', error);
                // 绘制黑色背景作为备选
                this.ctx.fillStyle = '#000';
                this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            }
        } else {
            // 视频未准备好，绘制黑色背景
            this.ctx.fillStyle = '#000';
            this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

            // 绘制加载文字
            this.ctx.fillStyle = '#fff';
            this.ctx.font = '24px Arial';
            this.ctx.textAlign = 'center';
            this.ctx.fillText('等待摄像头...', this.canvas.width / 2, this.canvas.height / 2);
        }
    }
    
    drawClouds() {
        const time = performance.now() / 5000;
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        
        // 云朵1
        this.ctx.beginPath();
        const cloud1X = (time * 50) % (this.canvas.width + 200) - 100;
        this.drawCloud(cloud1X, 100);
        this.ctx.fill();
        
        // 云朵2
        this.ctx.beginPath();
        const cloud2X = (time * 30 + this.canvas.width / 2) % (this.canvas.width + 200) - 100;
        this.drawCloud(cloud2X, 200);
        this.ctx.fill();
    }
    
    drawCloud(x, y) {
        this.ctx.arc(x, y, 30, 0, Math.PI * 2);
        this.ctx.arc(x + 25, y - 10, 25, 0, Math.PI * 2);
        this.ctx.arc(x + 50, y, 30, 0, Math.PI * 2);
        this.ctx.arc(x + 25, y + 10, 20, 0, Math.PI * 2);
    }
    
    drawNoseCursor() {
        const x = this.nosePosition.x;
        const y = this.nosePosition.y;
        
        // 绘制光标光晕
        const gradient = this.ctx.createRadialGradient(x, y, 0, x, y, CONFIG.NOSE_CURSOR_RADIUS * 2);
        gradient.addColorStop(0, 'rgba(255, 100, 100, 0.8)');
        gradient.addColorStop(1, 'rgba(255, 100, 100, 0)');
        
        this.ctx.beginPath();
        this.ctx.arc(x, y, CONFIG.NOSE_CURSOR_RADIUS * 2, 0, Math.PI * 2);
        this.ctx.fillStyle = gradient;
        this.ctx.fill();
        
        // 绘制光标核心
        this.ctx.beginPath();
        this.ctx.arc(x, y, CONFIG.NOSE_CURSOR_RADIUS, 0, Math.PI * 2);
        this.ctx.fillStyle = this.faceDetected ? '#00ff00' : '#ff6464';
        this.ctx.fill();
        
        // 绘制光标边框
        this.ctx.strokeStyle = 'white';
        this.ctx.lineWidth = 3;
        this.ctx.stroke();
    }
    
    drawDebugInfo() {
        // 绘制调试信息
        const lineHeight = 20;
        const startY = 10;
        const padding = 10;
        const boxWidth = 320;
        const boxHeight = 120;
        
        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
        this.ctx.fillRect(padding, startY, boxWidth, boxHeight);
        
        this.ctx.font = '13px monospace';
        this.ctx.fillStyle = '#00ff00';
        
        let y = startY + 20;
        this.ctx.fillText(`鼻子位置: (${Math.round(this.nosePosition.x)}, ${Math.round(this.nosePosition.y)})`, padding + 10, y);
        y += lineHeight;
        this.ctx.fillText(`面部检测: ${this.faceDetected ? '✓ 已检测' : '✗ 未检测'}`, padding + 10, y);
        y += lineHeight;
        this.ctx.fillText(`画布尺寸: ${this.canvas.width}x${this.canvas.height}`, padding + 10, y);
        y += lineHeight;
        
        if (this.drawParams) {
            this.ctx.fillText(`视频缩放: ${this.drawParams.scaleX.toFixed(3)}x, ${this.drawParams.scaleY.toFixed(3)}x`, padding + 10, y);
            y += lineHeight;
            this.ctx.fillText(`绘制偏移: (${Math.round(this.drawParams.drawX)}, ${Math.round(this.drawParams.drawY)})`, padding + 10, y);
        }
    }
    
    drawBoundingBox() {
        if (!this.lastBoundingBox || !this.drawParams) return;
        
        const bbox = this.lastBoundingBox;
        const { drawWidth, drawHeight, drawX, drawY } = this.drawParams;
        
        // 边界框使用归一化坐标（0-1）
        const x = bbox.x;
        const y = bbox.y;
        const width = bbox.width;
        const height = bbox.height;
        
        console.log('绘制边界框（归一化）:', { x, y, width, height });
        
        // 映射到画布坐标
        const mappedLeftX = drawX + x * drawWidth;
        const mappedRightX = drawX + (x + width) * drawWidth;
        const mappedTopY = drawY + y * drawHeight;
        const mappedBottomY = drawY + (y + height) * drawHeight;
        
        console.log('绘制边界框（画布坐标）:', { 
            leftX: mappedLeftX, 
            rightX: mappedRightX, 
            topY: mappedTopY, 
            bottomY: mappedBottomY 
        });
        
        // 镜像翻转x坐标
        const leftX = this.canvas.width - mappedRightX;
        const rightX = this.canvas.width - mappedLeftX;
        
        // 绘制边界框
        this.ctx.strokeStyle = '#00ff00';
        this.ctx.lineWidth = 3;
        this.ctx.strokeRect(leftX, mappedTopY, rightX - leftX, mappedBottomY - mappedTopY);
        
        // 绘制边界框中心（应该是鼻子位置）
        this.ctx.fillStyle = '#ffff00';
        this.ctx.beginPath();
        this.ctx.arc(this.nosePosition.x, this.nosePosition.y, 5, 0, Math.PI * 2);
        this.ctx.fill();
    }
    
    endGame() {
        this.state = GameState.ENDED;
        clearInterval(this.timerInterval);
        cancelAnimationFrame(this.gameLoopId);
        
        if (this.camera) {
            this.camera.stop();
        }
        
        // 显示结束屏幕
        document.getElementById('gameScreen').style.display = 'none';
        document.getElementById('endScreen').style.display = 'flex';
        document.getElementById('finalScore').textContent = this.score;
        
        // 显示评价信息
        let message = '';
        if (this.score >= 200) {
            message = '🏆 太厉害了！你是气球捕捉大师！';
        } else if (this.score >= 100) {
            message = '👏 很棒！你的鼻子功夫不错！';
        } else if (this.score >= 50) {
            message = '😊 不错！继续努力！';
        } else {
            message = '💪 加油！多练习就能提高分数！';
        }
        document.getElementById('scoreMessage').textContent = message;
    }
}

// 气球类
class Balloon {
    constructor(x, y, speed) {
        this.type = ElementType.BALLOON;
        this.x = x;
        this.y = y;
        this.speed = speed;
        this.radius = 30;
        this.color = this.getRandomColor();
        this.wobbleOffset = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.02;
    }
    
    getRandomColor() {
        const colors = ['#ff6b6b', '#4ecdc4', '#45b7d1', '#96ceb4', '#ffeaa7', '#dfe6e9', '#fd79a8', '#a29bfe'];
        return colors[Math.floor(Math.random() * colors.length)];
    }
    
    update(deltaTime) {
        this.y -= this.speed * (deltaTime / 16);
        this.wobbleOffset += this.wobbleSpeed * (deltaTime / 16);
    }
    
    draw(ctx) {
        const wobble = Math.sin(this.wobbleOffset) * 5;
        
        // 绘制气球线
        ctx.beginPath();
        ctx.moveTo(this.x + wobble, this.y + this.radius);
        ctx.quadraticCurveTo(
            this.x + wobble + Math.sin(this.wobbleOffset * 2) * 10,
            this.y + this.radius + 30,
            this.x + wobble,
            this.y + this.radius + 60
        );
        ctx.strokeStyle = '#888';
        ctx.lineWidth = 2;
        ctx.stroke();
        
        // 绘制气球本体
        ctx.beginPath();
        ctx.ellipse(this.x + wobble, this.y, this.radius, this.radius * 1.2, 0, 0, Math.PI * 2);
        ctx.fillStyle = this.color;
        ctx.fill();
        
        // 绘制气球高光
        ctx.beginPath();
        ctx.ellipse(
            this.x + wobble - this.radius * 0.3,
            this.y - this.radius * 0.3,
            this.radius * 0.2,
            this.radius * 0.25,
            -Math.PI / 4,
            0, Math.PI * 2
        );
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.fill();
    }
    
    isOffScreen(height) {
        return this.y < -this.radius * 2;
    }
}

// 泡泡类
class Bubble {
    constructor(x, y, speed) {
        this.type = ElementType.BUBBLE;
        this.x = x;
        this.y = y;
        this.speed = speed;
        this.radius = 20;
        this.color = 'rgba(200, 220, 255, 0.5)';
        this.wobbleOffset = Math.random() * Math.PI * 2;
        this.wobbleSpeed = 0.03;
    }
    
    update(deltaTime) {
        this.y -= this.speed * (deltaTime / 16);
        this.wobbleOffset += this.wobbleSpeed * (deltaTime / 16);
    }
    
    draw(ctx) {
        const wobble = Math.sin(this.wobbleOffset) * 8;
        
        // 绘制泡泡
        ctx.beginPath();
        ctx.arc(this.x + wobble, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = this.color;
        ctx.fill();
        
        // 绘制泡泡边框
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 2;
        ctx.stroke();
        
        // 绘制高光
        ctx.beginPath();
        ctx.arc(
            this.x + wobble - this.radius * 0.3,
            this.y - this.radius * 0.3,
            this.radius * 0.2,
            0, Math.PI * 2
        );
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fill();
    }
    
    isOffScreen(height) {
        return this.y < -this.radius * 2;
    }
}

// 炸弹类
class Bomb {
    constructor(x, y, speed) {
        this.type = ElementType.BOMB;
        this.x = x;
        this.y = y;
        this.speed = speed;
        this.radius = 35;
        this.color = '#2c3e50';
        this.rotation = 0;
        this.rotationSpeed = 0.02;
    }
    
    update(deltaTime) {
        this.y -= this.speed * (deltaTime / 16);
        this.rotation += this.rotationSpeed * (deltaTime / 16);
    }
    
    draw(ctx) {
        // 绘制炸弹主体
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = this.color;
        ctx.fill();
        
        // 绘制炸弹条纹
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.rotation);
        
        for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(this.radius * Math.cos((i * Math.PI * 2) / 3), this.radius * Math.sin((i * Math.PI * 2) / 3));
            ctx.strokeStyle = '#e74c3c';
            ctx.lineWidth = 3;
            ctx.stroke();
        }
        
        ctx.restore();
        
        // 绘制引信
        ctx.beginPath();
        ctx.moveTo(this.x, this.y - this.radius);
        ctx.lineTo(this.x + 5, this.y - this.radius - 15);
        ctx.strokeStyle = '#8B4513';
        ctx.lineWidth = 3;
        ctx.stroke();
        
        // 绘制火花
        const sparkOffset = Math.sin(performance.now() / 100) * 3;
        ctx.beginPath();
        ctx.arc(this.x + 5 + sparkOffset, this.y - this.radius - 18, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#f39c12';
        ctx.fill();
    }
    
    isOffScreen(height) {
        return this.y < -this.radius * 2;
    }
}

// 粒子类
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.radius = Math.random() * 5 + 3;
        this.speed = Math.random() * 3 + 2;
        this.angle = Math.random() * Math.PI * 2;
        this.life = 1;
        this.decay = Math.random() * 0.02 + 0.02;
    }
    
    update(deltaTime) {
        this.x += Math.cos(this.angle) * this.speed * (deltaTime / 16);
        this.y += Math.sin(this.angle) * this.speed * (deltaTime / 16);
        this.speed *= 0.98;
        this.life -= this.decay * (deltaTime / 16);
    }
    
    draw(ctx) {
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = this.color.replace(')', `, ${this.life})`).replace('rgb', 'rgba').replace('#', '');
        
        // 如果是十六进制颜色，转换为rgba
        if (this.color.startsWith('#')) {
            const hex = this.color.replace('#', '');
            const r = parseInt(hex.substring(0, 2), 16);
            const g = parseInt(hex.substring(2, 4), 16);
            const b = parseInt(hex.substring(4, 6), 16);
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${this.life})`;
        }
        
        ctx.fill();
    }
}

// 初始化游戏
let game;
window.addEventListener('load', () => {
    game = new Game();
});
