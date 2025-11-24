import { _decorator, Component, Input, input, KeyCode, RigidBody2D, Vec2, Vec3, EventKeyboard, Collider2D, IPhysics2DContact, Label, Button, Node, Sprite, Color, math, Animation, CCInteger } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('PlayerController')
export class PlayerController extends Component {
    @property
    moveSpeed: number = 300;

    @property
    jumpForce: number = 600;

    @property
    coyoteTimeWindow: number = 150; // 郊狼时间（毫秒）

    @property
    jumpInputBuffer: number = 100; // 预输入缓冲（毫秒）

    @property
    dashSpeed: number = 800; // 冲刺速度
    @property
    dashDuration: number = 0.2; // 冲刺持续时间（秒）
    @property
    dashCooldown: number = 1; // 冲刺冷却时间（秒）

    // 冲刺特效相关属性
    // 在属性定义部分添加特效大小控制属性
    @property(Node)
    dashEffect: Node = null; // 冲刺特效节点
    
    @property(Color)
    @property
    // 使用更鲜艳的蓝色，接近《蔚蓝》游戏中玛德琳的蓝色效果
    dashEffectColor: Color = new Color(10, 100, 200, 255); // 冲刺特效颜色
    
    @property
    dashEffectScale: number = 1.5; // 冲刺光环特效大小
    
    @property
    trailElementScale: number = 0.8; // 拖尾元素大小比例
    
    @property(CCInteger)
    trailLength: number = 5; // 拖尾长度
    
    @property(CCInteger)
    trailSpacing: number = 10; // 拖尾间隔像素

    // 绑定UI元素
    @property(Label)
    statusLabel: Label = null;
    
    @property(Sprite)
    playerSprite: Sprite = null; // 角色精灵组件
    
    private originalColor: Color = new Color(255, 0, 0, 255); // 初始红色
    // 首先，修改冷却颜色为更接近玛德琳蓝色头发的颜色
    private cooldownColor: Color = new Color(113, 181, 209, 255); // 蔚蓝游戏中玛德琳蓝色头发的颜色
    
    @property(Button)
    resetButton: Button = null; // 玩家子节点

    // 主角初始状态（用于重置）
    private initialState: {
        position: Vec3;
        linearVelocity: Vec2;
        angularVelocity: number;
        gravityScale: number; // 新增：记录初始重力缩放
        isJumping: boolean;
        isTouchingGround: boolean;
        moveDir: number;
        hasDoubleJumped: boolean; // 新增：记录初始二段跳状态
    } = {
        position: new Vec3(0, 0, 0),
        linearVelocity: Vec2.ZERO,
        angularVelocity: 0,
        gravityScale: 1, // 初始重力缩放默认1
        isJumping: false,
        isTouchingGround: false,
        moveDir: 0,
        hasDoubleJumped: false // 初始未使用二段跳
    };

    private rigidBody: RigidBody2D = null;
    private isJumping: boolean = false;
    private isTouchingGround: boolean = false;
    private moveDir: number = 0;
    private hasDoubleJumped: boolean = false; // 新增：是否已使用二段跳

    // 郊狼时间变量
    private coyoteTimeElapsed: number = 0;
    private isInCoyoteTime: boolean = false;

    // 预输入变量
    private hasJumpInput: boolean = false;
    private jumpInputElapsed: number = 0;

    // 冲刺相关变量
    private isDashing: boolean = false;
    private dashTimer: number = 0;
    private dashCooldownTimer: number = 0;
    private dashDirection: number = 0; // 1:右, -1:左
    
    // 冲刺特效相关变量
    private trailElements: Node[] = []; // 存储拖尾元素
    private lastTrailPosition: Vec3 = new Vec3(); // 上次生成拖尾的位置
    private trailOpacity: number = 255; // 拖尾透明度

    // 地图节点名称列表（包含地面和平台）
    private mapNodeNames: string[] = ["GroundBody", "pf1body", "pf2body"];

    onLoad() {
        // 保存初始状态
        this.initialState.position = this.node.position.clone();
        this.rigidBody = this.getComponent(RigidBody2D);
        
        // 获取角色精灵组件
        if (!this.playerSprite) {
            this.playerSprite = this.getComponent(Sprite);
        }
        
        // 保存原始颜色（如果有精灵组件）
        if (this.playerSprite) {
            this.originalColor = new Color(
                this.playerSprite.color.r,
                this.playerSprite.color.g,
                this.playerSprite.color.b,
                this.playerSprite.color.a
            );
        }
        if (this.rigidBody) {
            this.initialState.linearVelocity = this.rigidBody.linearVelocity.clone();
            this.initialState.angularVelocity = this.rigidBody.angularVelocity;
            this.initialState.gravityScale = this.rigidBody.gravityScale; // 记录初始重力缩放
            this.rigidBody.allowSleep = false;
            this.rigidBody.gravityScale = 1;
            this.rigidBody.fixedRotation = true; // 禁用旋转
        }

        const collider = this.getComponent(Collider2D);
        if (collider) {
            collider.on(Contact2DType.BEGIN_CONTACT, this.onBeginContact, this);
            collider.on(Contact2DType.END_CONTACT, this.onEndContact, this);
        }

        // 绑定重置按钮事件
        if (this.resetButton) {
            this.resetButton.node.on(Button.EventType.CLICK, this.onResetClick, this);
            this.resetButton.node.setPosition(new Vec3(150, 100, 0));
        }
        
        // 初始化冲刺特效
        this.initDashEffect();
    }
    private updatePlayerColor() {
        if (!this.playerSprite) return;
        
        if (this.isDashing || this.dashCooldownTimer > 0) {
            // 冲刺期间和冷却期间都显示蓝色
            this.playerSprite.color = new Color(
                this.cooldownColor.r,
                this.cooldownColor.g,
                this.cooldownColor.b,
                this.cooldownColor.a
            );
        } else {
            // 冲刺和冷却结束恢复原始颜色
            this.playerSprite.color = new Color(
                this.originalColor.r,
                this.originalColor.g,
                this.originalColor.b,
                this.originalColor.a
            );
        }
    }
    // 初始化冲刺特效
    private initDashEffect() {
        // 如果没有指定特效节点，则创建一个默认的
        if (!this.dashEffect) {
            this.dashEffect = new Node('DashEffect');
            this.dashEffect.parent = this.node.parent;
            this.dashEffect.active = false;
            
            // 设置冲刺光环特效大小
            this.dashEffect.scale = new Vec3(this.dashEffectScale, this.dashEffectScale, 1);
            
            // 创建一个简单的冲刺光环
            const spriteNode = new Node('DashAura');
            spriteNode.parent = this.dashEffect;
            const sprite = spriteNode.addComponent(Sprite);
            
            // 创建一个简单的圆形材质（在实际项目中应该使用真实的材质）
            // 这里我们只是设置基本属性，在Cocos Creator编辑器中需要进一步设置
            // 创建新的Color对象而不是直接引用
            sprite.color = new Color(
                this.dashEffectColor.r,
                this.dashEffectColor.g,
                this.dashEffectColor.b,
                this.dashEffectColor.a
            );
        }
    }

    private onResetClick() {
        // 重置玩家位置
        this.node.setPosition(this.initialState.position);
        // 重置刚体状态
        if (this.rigidBody) {
            this.rigidBody.linearVelocity = this.initialState.linearVelocity.clone();
            this.rigidBody.angularVelocity = this.initialState.angularVelocity;
            this.rigidBody.gravityScale = this.initialState.gravityScale; // 恢复初始重力
        }
        // 重置所有状态变量
        this.isJumping = this.initialState.isJumping;
        this.isTouchingGround = this.initialState.isTouchingGround;
        this.moveDir = this.initialState.moveDir;
        this.hasDoubleJumped = this.initialState.hasDoubleJumped; // 重置二段跳状态
        this.coyoteTimeElapsed = 0;
        this.isInCoyoteTime = false;
        this.hasJumpInput = false;
        this.jumpInputElapsed = 0;
        // 重置冲刺状态
        this.isDashing = false;
        this.dashTimer = 0;
        this.dashCooldownTimer = 0;

        // 清理冲刺特效
        this.clearDashEffect();

        // 重置角色颜色
        this.updatePlayerColor();
        
        this.showStatus("已重置：按钮跟随玩家移动，冲刺无下坠，支持二段跳，添加冲刺特效");
    }

    start() {
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
        if (this.statusLabel) {
            this.showStatus("准备就绪：L键冲刺（无下坠，带特效），空格跳跃（支持二段跳），A/D移动");
        }
    }

    update(deltaTime: number) {
        if (!this.rigidBody || !this.statusLabel) return;

        // 更新冲刺状态
        this.updateDash(deltaTime);
        // 更新预输入缓冲
        this.updateJumpInputBuffer(deltaTime);
        // 更新郊狼时间
        this.updateCoyoteTime(deltaTime);
        // 检测跳跃输入触发
        this.checkJumpInputTrigger();
        
        // 处理移动（冲刺状态下不响应普通移动）
        if (!this.isDashing) {
            const currentVelocity = this.rigidBody.linearVelocity;
            this.rigidBody.linearVelocity = new Vec2(this.moveDir * this.moveSpeed, currentVelocity.y);
        }
        
        // 更新冷却时间
        if (this.dashCooldownTimer > 0) {
            this.dashCooldownTimer -= deltaTime;
        }

        // 更新冲刺特效
        if (this.isDashing) {
            this.updateDashEffect();
        }
        
        // 更新角色颜色（根据冲刺冷却状态）
        this.updatePlayerColor();

        this.updateStatusDisplay();
    }

    // 冲刺逻辑更新
    private updateDash(deltaTime: number) {
        if (this.isDashing) {
            this.dashTimer += deltaTime;
            // 冲刺时重力缩放设为0，实现无下坠
            this.rigidBody.gravityScale = 0;
            // 应用冲刺速度（Y轴速度固定为0，完全无下坠）
            this.rigidBody.linearVelocity = new Vec2(
                this.dashDirection * this.dashSpeed,
                0 // 锁定Y轴速度为0，彻底消除下坠
            );
            
            // 冲刺结束
            if (this.dashTimer >= this.dashDuration) {
                this.isDashing = false;
                this.dashTimer = 0;
                this.dashCooldownTimer = this.dashCooldown; // 开始冷却
                // 恢复初始重力缩放
                this.rigidBody.gravityScale = this.initialState.gravityScale;
                
                // 清理冲刺特效
                this.clearDashEffect();
            }
        }
    }
    
    // 更新冲刺特效
    private updateDashEffect() {
        // 更新主冲刺特效位置
        if (this.dashEffect) {
            this.dashEffect.setPosition(this.node.position);
            
            // 根据冲刺方向调整特效方向
            const scale = this.dashEffect.scale.clone();
            scale.x = this.dashDirection > 0 ? 1 : -1;
            this.dashEffect.scale = scale;
        }
        
        // 创建拖尾效果
        const currentPosition = this.node.position.clone();
        const distance = Vec3.distance(currentPosition, this.lastTrailPosition);
        
        if (distance >= this.trailSpacing) {
            this.createTrailElement(currentPosition);
            this.lastTrailPosition = currentPosition.clone();
        }
        
        // 更新所有拖尾元素
        this.updateTrailElements();
    }
    
    // 创建拖尾元素
    private createTrailElement(position: Vec3) {
        // 如果拖尾元素过多，移除最老的
        if (this.trailElements.length >= this.trailLength) {
            const oldestTrail = this.trailElements.shift();
            if (oldestTrail && oldestTrail.isValid) {
                oldestTrail.destroy();
            }
        }
        
        // 创建新的拖尾元素
        const trailNode = new Node('TrailElement');
        trailNode.parent = this.node.parent;
        trailNode.setPosition(position);
        
        // 为拖尾元素添加精灵组件
        const sprite = trailNode.addComponent(Sprite);
        // 关键修复：从角色精灵获取纹理并应用到拖尾元素
        if (this.playerSprite && this.playerSprite.spriteFrame) {
            sprite.spriteFrame = this.playerSprite.spriteFrame;
        }
        // 创建新的Color对象而不是直接修改属性
        sprite.color = new Color(
            this.dashEffectColor.r,
            this.dashEffectColor.g,
            this.dashEffectColor.b,
            this.trailOpacity
        );
        
        // 调整拖尾元素大小（使用自定义比例）
        const scale = this.node.scale.clone();
        scale.multiplyScalar(this.trailElementScale);
        trailNode.scale = scale;
        
        // 添加到拖尾元素列表
        this.trailElements.push(trailNode);
    }
    
    // 更新拖尾元素
    private updateTrailElements() {
        // 计算每个拖尾元素的透明度衰减
        const opacityStep = this.trailOpacity / this.trailLength;
        
        this.trailElements.forEach((trail, index) => {
            if (trail && trail.isValid) {
                const sprite = trail.getComponent(Sprite);
                if (sprite) {
                    // 修复透明度计算，确保拖尾元素正确显示蓝色并随时间自然淡出
                    const currentOpacity =255 - this.trailOpacity + (index * opacityStep);
                    // 创建新的Color对象而不是直接修改属性
                    sprite.color = new Color(
                        this.dashEffectColor.r,
                        this.dashEffectColor.g,
                        this.dashEffectColor.b,
                        currentOpacity
                    );
                }
                
                // 轻微的缩放效果
                const scaleFactor = 1;
                const scale = this.node.scale.clone();
                scale.multiplyScalar(scaleFactor);
                trail.scale = scale;
            }
        });
    }
    
    // 清理冲刺特效
    private clearDashEffect() {
        // 隐藏主冲刺特效
        if (this.dashEffect) {
            this.dashEffect.active = false;
        }
        
        // 清理所有拖尾元素
        for (const trail of this.trailElements) {
            if (trail && trail.isValid) {
                trail.destroy();
            }
        }
        this.trailElements = [];
    }

    private updateJumpInputBuffer(deltaTime: number) {
        if (this.hasJumpInput) {
            this.jumpInputElapsed += deltaTime * 1000;
            if (this.jumpInputElapsed >= this.jumpInputBuffer) {
                this.hasJumpInput = false;
                this.jumpInputElapsed = 0;
            }
        }
    }

    private checkJumpInputTrigger() {
        if (this.hasJumpInput && this.canJump()) {
            this.jump();
            this.hasJumpInput = false;
            this.jumpInputElapsed = 0;
        }
    }

    private updateCoyoteTime(deltaTime: number) {
        if (this.isTouchingGround) {
            this.isInCoyoteTime = false;
            this.coyoteTimeElapsed = 0;
        } else if (!this.isJumping && !this.isDashing) { // 冲刺时不计算郊狼时间
            this.coyoteTimeElapsed += deltaTime * 1000;
            this.isInCoyoteTime = this.coyoteTimeElapsed < this.coyoteTimeWindow;
        } else {
            this.isInCoyoteTime = false;
        }
    }

    private updateStatusDisplay() {
        const yVelocity = this.rigidBody.linearVelocity.y;
        const statusText = `
状态：${this.isJumping ? '【空中】' : (this.isTouchingGround ? '【地面】' : (this.isDashing ? '【冲刺中（无下坠，带特效）】' : '【郊狼时间】'))}
可跳跃：${this.canJump() ? '✅' : '❌'}
${this.isJumping ? `二段跳可用：${!this.hasDoubleJumped ? '✅' : '❌'}` : ''}
预输入：${this.hasJumpInput ? `✅（剩余${(this.jumpInputBuffer - this.jumpInputElapsed).toFixed(0)}ms）` : '❌'}
碰撞地面：${this.isTouchingGround ? '✅' : '❌'}
冲刺状态：${this.isDashing ? '【冲刺中】' : (this.dashCooldownTimer > 0 ? `【冷却中：${this.dashCooldownTimer.toFixed(1)}s】` : '【就绪】')}
Y轴速度：${yVelocity.toFixed(1)}
        `;
        this.showStatus(statusText.trim());
    }

    private canJump(): boolean {
        // 冲刺时不可跳跃
        return !this.isDashing && (this.isTouchingGround || this.isInCoyoteTime || !this.hasDoubleJumped);
    }

    private showStatus(text: string) {
        if (this.statusLabel) {
            this.statusLabel.string = text;
        }
    }

    // 碰撞开始（检测所有地图节点）
    private onBeginContact(selfCollider: Collider2D, otherCollider: Collider2D, contact: IPhysics2DContact | null) {
        if (this.mapNodeNames.indexOf(otherCollider.node.name) !== -1) {
            this.isTouchingGround = true;
            this.isJumping = false;
            this.hasDoubleJumped = false; // 落地时重置二段跳状态
            this.checkJumpInputTrigger();
        }
    }

    // 碰撞结束（检测所有地图节点）
    private onEndContact(selfCollider: Collider2D, otherCollider: Collider2D) {
        if (this.mapNodeNames.indexOf(otherCollider.node.name) !== -1) {
            this.isTouchingGround = false;
        }
    }

    private onKeyDown(event: EventKeyboard) {
        switch (event.keyCode) {
            case KeyCode.KEY_A:
            case KeyCode.ARROW_LEFT:
                this.moveDir = -1;
                break;
            case KeyCode.KEY_D:
            case KeyCode.ARROW_RIGHT:
                this.moveDir = 1;
                break;
            case KeyCode.SPACE:
                if (!this.canJump()) {
                    this.hasJumpInput = true;
                    this.jumpInputElapsed = 0;
                    this.showStatus("记录预输入：落地后自动跳跃");
                } else {
                    this.jump();
                }
                break;
            case KeyCode.KEY_L: // L键冲刺
                this.triggerDash();
                break;
            case KeyCode.KEY_B:
                this.node.setPosition(this.initialState.position);
        }
    }

    // 触发冲刺
    private triggerDash() {
        // 冲刺条件：不在冲刺中且不在冷却中
        if (!this.isDashing && this.dashCooldownTimer <= 0) {
            // 确定冲刺方向（优先使用当前移动方向，否则默认向右）
            this.dashDirection = this.moveDir !== 0 ? this.moveDir : 1;
            this.isDashing = true;
            this.dashTimer = 0;
            
            // 激活冲刺特效
            if (this.dashEffect) {
                this.dashEffect.active = true;
            }
            this.lastTrailPosition = this.node.position.clone();
            
            this.showStatus(`向${this.dashDirection > 0 ? '右' : '左'}冲刺（无下坠，带特效）！`);
        }
    }

    private onKeyUp(event: EventKeyboard) {
        if (
            (event.keyCode === KeyCode.KEY_A || event.keyCode === KeyCode.ARROW_LEFT) && this.moveDir === -1 ||
            (event.keyCode === KeyCode.KEY_D || event.keyCode === KeyCode.ARROW_RIGHT) && this.moveDir === 1
        ) {
            this.moveDir = 0;
        }
    }

    private jump() {
        if (this.canJump() && this.rigidBody) {
            const currentVelocity = this.rigidBody.linearVelocity;
            this.rigidBody.linearVelocity = new Vec2(currentVelocity.x, 0);
            this.rigidBody.applyForceToCenter(new Vec2(0, this.jumpForce), true);
            this.isJumping = true;
            this.isInCoyoteTime = false;
            
            // 标记已经使用了二段跳
            if (!this.isTouchingGround && !this.isInCoyoteTime) {
                this.hasDoubleJumped = true;
                this.showStatus("执行二段跳！");
            } else {
                this.showStatus("执行跳跃：进入空中");
            }
        }
    }

    onDestroy() {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this.onKeyUp, this);
        
        const collider = this.getComponent(Collider2D);
        if (collider) {
            collider.off(Contact2DType.BEGIN_CONTACT, this.onBeginContact, this);
            collider.off(Contact2DType.END_CONTACT, this.onEndContact, this);
        }

        if (this.resetButton) {
            this.resetButton.node.off(Button.EventType.CLICK, this.onResetClick, this);
        }
        
        // 清理特效
        this.clearDashEffect();
    }
}

const Contact2DType = {
    BEGIN_CONTACT: 'begin-contact',
    END_CONTACT: 'end-contact',
    PRE_SOLVE: 'pre-solve',
    POST_SOLVE: 'post-solve'
};


    
